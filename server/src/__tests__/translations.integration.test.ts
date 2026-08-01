import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../app';
import type { AppConfig } from '../config';
import type { DocumentDraft } from '../contracts';
import { createDatabase } from '../db';
import { fixturePath } from '../services/fixtureDocuments';
import type { TranslationNarrativeGenerator } from '../services/translation';

const FIXED_NOW = new Date('2026-07-31T10:00:00.000Z');

describe('document translation API', () => {
  let temporaryDirectory: string;
  let database: DatabaseSync;
  let config: AppConfig;

  beforeEach(() => {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'care-circle-translations-'));
    config = {
      port: 0,
      databasePath: path.join(temporaryDirectory, 'care-circle.sqlite'),
      storagePath: path.join(temporaryDirectory, 'uploads'),
      fixtureMode: true,
      models: {
        ocr: 'mistral-ocr-latest',
        vision: 'mistral-small-latest',
        text: 'mistral-small-latest',
        audio: 'voxtral-mini-latest',
        reconciliation: 'mistral-medium-latest',
      },
    };
    database = createDatabase(config.databasePath);
  });

  afterEach(() => {
    database.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  function app(translationGenerator?: TranslationNarrativeGenerator) {
    return createApp({
      database,
      config,
      now: () => new Date(FIXED_NOW),
      translationGenerator,
    });
  }

  async function createConfirmedDocument() {
    const ingested = await request(app())
      .post('/api/documents/ingest')
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .field('residentId', 'resident-b-translation')
      .field('documentType', 'discharge_summary')
      .field('providerAsWritten', 'Harbour Hospital')
      .field('specialtyAsWritten', 'General medicine')
      .field('documentDateAsWritten', '18 June 2026')
      .attach('file', fixturePath('clean-discharge.docx'))
      .expect(201);
    const draft = ingested.body.draft as DocumentDraft;
    const confirmed = await request(app())
      .post(`/api/documents/drafts/${draft.id}/confirm`)
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .send({
        metadata: {
          documentType: draft.documentType,
          providerAsWritten: draft.providerAsWritten,
          specialtyAsWritten: draft.specialtyAsWritten,
          documentDateAsWritten: draft.documentDateAsWritten,
        },
        claims: draft.proposedClaims,
        resolvedUncertainties: [],
      })
      .expect(201);
    return confirmed.body.document;
  }

  it('creates English and Chinese translations while preserving confirmed strings', async () => {
    const document = await createConfirmedDocument();
    const english = await request(app())
      .post(`/api/documents/${document.id}/translate`)
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .send({ language: 'en' })
      .expect(201);
    const chinese = await request(app())
      .post(`/api/documents/${document.id}/translate`)
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .send({ language: 'zh-CN' })
      .expect(201);

    for (const response of [english, chinese]) {
      expect(response.body.translation).toMatchObject({
        documentId: document.id,
        documentRevision: 1,
        cached: false,
        content: {
          documentId: document.id,
          documentRevision: 1,
          medications: [
            expect.objectContaining({
              claimId: document.claims.medications[0].id,
              nameAsWritten: 'Metformin',
              doseAsWritten: '500 mg',
            }),
          ],
          instructions: [
            expect.objectContaining({
              claimId: document.claims.instructions[0].id,
              dueDateAsWritten: '25 June 2026',
              dueDateIso: '2026-06-25',
            }),
          ],
        },
      });
    }
    expect(english.body.translation.readabilityGrade).toBeGreaterThanOrEqual(5.5);
    expect(english.body.translation.readabilityGrade).toBeLessThanOrEqual(7.5);
    expect(chinese.body.translation.readabilityGrade).toBeNull();
    expect(chinese.body.translation.content.medications[0].explanation).toMatch(/[\u4e00-\u9fff]/);
    expect(chinese.body.translation.content.medications[0].nameAsWritten).toBe('Metformin');
  });

  it('returns the revision-aware cached translation without generating a duplicate', async () => {
    const document = await createConfirmedDocument();
    const first = await request(app())
      .post(`/api/documents/${document.id}/translate`)
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .send({ language: 'en' })
      .expect(201);
    const cached = await request(app())
      .post(`/api/documents/${document.id}/translate`)
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .send({ language: 'en' })
      .expect(200);
    expect(cached.body.translation.id).toBe(first.body.translation.id);
    expect(cached.body.translation.cached).toBe(true);
    expect(database.prepare('SELECT COUNT(*) AS count FROM translations').get()).toEqual({ count: 1 });

    database.prepare('UPDATE documents SET revision = 2 WHERE id = ?').run(document.id);
    const nextRevision = await request(app())
      .post(`/api/documents/${document.id}/translate`)
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .send({ language: 'en' })
      .expect(201);
    expect(nextRevision.body.translation.documentRevision).toBe(2);
    expect(nextRevision.body.translation.id).not.toBe(first.body.translation.id);
    expect(database.prepare('SELECT COUNT(*) AS count FROM translations').get()).toEqual({ count: 2 });

    const plan = database
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT *
         FROM translations
         WHERE document_id = ? AND language = ? AND document_revision = ?`
      )
      .all(document.id, 'en', 2) as Array<{ detail: string }>;
    expect(plan.some((row) => row.detail.includes('sqlite_autoindex_translations'))).toBe(true);
  });

  it('retries one malformed model response and returns a safe template after the second', async () => {
    const document = await createConfirmedDocument();
    config.fixtureMode = false;
    config.mistralApiKey = 'synthetic-test-key';
    let calls = 0;
    const malformedGenerator: TranslationNarrativeGenerator = async () => {
      calls += 1;
      return { medications: [], instructions: [], labResults: [] };
    };
    const fallback = await request(app(malformedGenerator))
      .post(`/api/documents/${document.id}/translate`)
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .send({ language: 'en' })
      .expect(201);
    expect(calls).toBe(2);
    expect(fallback.body.translation).toMatchObject({
      model: 'safe-template-fallback-v1',
      content: {
        medications: [expect.objectContaining({ claimId: expect.any(String) })],
        instructions: [expect.objectContaining({ claimId: expect.any(String) })],
      },
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM translations').get()).toEqual({ count: 1 });
  });

  it('validates the requested language and confirmed document ID', async () => {
    const invalidLanguage = await request(app())
      .post('/api/documents/not-a-document/translate')
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .send({ language: 'fr' })
      .expect(400);
    expect(invalidLanguage.body.error.code).toBe('INVALID_TRANSLATION_REQUEST');

    const missingDocument = await request(app())
      .post('/api/documents/not-a-document/translate')
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .send({ language: 'en' })
      .expect(404);
    expect(missingDocument.body.error.code).toBe('DOCUMENT_NOT_FOUND');
  });
});
