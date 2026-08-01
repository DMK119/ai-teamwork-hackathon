import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../app';
import type { AppConfig } from '../config';
import type { ClaimSet, DocumentDraft } from '../contracts';
import { createDatabase } from '../db';
import { extractDocxText, extractPdfText } from '../lib/textExtract';
import { fixturePath } from '../services/fixtureDocuments';

const FIXED_NOW = new Date('2026-07-31T10:00:00.000Z');

describe('document ingestion and confirmation', () => {
  let temporaryDirectory: string;
  let database: DatabaseSync;
  let config: AppConfig;
  let currentTime: Date;

  beforeEach(() => {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'care-circle-documents-'));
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
    currentTime = new Date(FIXED_NOW);
    database = createDatabase(config.databasePath);
  });

  afterEach(() => {
    database.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  function app() {
    return createApp({ database, config, now: () => new Date(currentTime) });
  }

  function ingest(filename: string, options?: { residentId?: string; documentType?: string }) {
    return request(app())
      .post('/api/documents/ingest')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .field('residentId', options?.residentId ?? 'resident-a-medication')
      .field('documentType', options?.documentType ?? 'after_visit_summary')
      .field('providerAsWritten', 'Synthetic provider')
      .field('specialtyAsWritten', 'General practice')
      .field('documentDateAsWritten', '1 July 2026')
      .attach('file', fixturePath(filename));
  }

  function confirmationBody(draft: DocumentDraft, claims: ClaimSet = draft.proposedClaims) {
    return {
      metadata: {
        documentType: draft.documentType,
        providerAsWritten: draft.providerAsWritten,
        specialtyAsWritten: draft.specialtyAsWritten,
        documentDateAsWritten: draft.documentDateAsWritten,
      },
      claims,
      resolvedUncertainties: [],
    };
  }

  it.each([
    ['clean-after-visit.pdf', 'application/pdf', 'high'],
    [
      'clean-discharge.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'high',
    ],
    ['clean-pharmacy-label.png', 'image/png', 'high'],
    ['uncertain-metoprolol-label.jpg', 'image/jpeg', 'uncertain'],
  ])('accepts and schema-validates the synthetic %s fixture', async (filename, mimeType, confidence) => {
    const response = await ingest(
      filename,
      filename.includes('label') ? { documentType: 'prescription_label' } : undefined
    ).expect(201);
    expect(response.body.draft).toMatchObject({
      processingStatus: 'ready',
      mimeType,
      extractionConfidence: confidence,
      originalFilename: filename,
    });
    expect(response.body.draft.rawText.toLowerCase()).toContain('synthetic');
    expect(response.body.draft.proposedClaims).toEqual(
      expect.objectContaining({
        medications: expect.any(Array),
        instructions: expect.any(Array),
        labResults: expect.any(Array),
      })
    );
    expect(fs.existsSync(path.join(config.storagePath, 'drafts', response.body.draft.id))).toBe(true);
  });

  it('uses direct extraction for digital PDF and DOCX sources', async () => {
    const pdfText = await extractPdfText(fs.readFileSync(fixturePath('clean-after-visit.pdf')));
    const docxText = await extractDocxText(fs.readFileSync(fixturePath('clean-discharge.docx')));
    expect(pdfText).toContain('Apixaban 5 mg');
    expect(docxText).toContain('Metformin 500 mg with breakfast.');
  });

  it('rejects extension, MIME and signature mismatches', async () => {
    const mismatch = await request(app())
      .post('/api/documents/ingest')
      .set('X-Demo-Actor-Id', 'self-demo')
      .field('residentId', 'resident-a-medication')
      .field('documentType', 'other')
      .attach('file', Buffer.from('%PDF-not-a-png'), {
        filename: 'pretend.png',
        contentType: 'image/png',
      })
      .expect(415);
    expect(mismatch.body.error).toEqual({
      code: 'FILE_SIGNATURE_MISMATCH',
      message: 'The file contents do not match its extension and file type.',
      retryable: false,
    });

    const unsupported = await request(app())
      .post('/api/documents/ingest')
      .set('X-Demo-Actor-Id', 'self-demo')
      .field('residentId', 'resident-a-medication')
      .field('documentType', 'other')
      .attach('file', Buffer.from('synthetic text'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      })
      .expect(415);
    expect(unsupported.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
  });

  it('rejects files larger than 25 MB without creating a draft', async () => {
    const response = await request(app())
      .post('/api/documents/ingest')
      .set('X-Demo-Actor-Id', 'self-demo')
      .field('residentId', 'resident-a-medication')
      .field('documentType', 'other')
      .attach('file', Buffer.alloc(25 * 1024 * 1024 + 1, 1), {
        filename: 'oversized.png',
        contentType: 'image/png',
      })
      .expect(413);
    expect(response.body.error.code).toBe('FILE_TOO_LARGE');
    expect(database.prepare('SELECT COUNT(*) AS count FROM document_drafts').get()).toEqual({ count: 0 });
  });

  it('retains an error draft and returns a retryable failure for an unknown fixture', async () => {
    const unknownPng = Buffer.concat([
      fs.readFileSync(fixturePath('clean-pharmacy-label.png')),
      Buffer.from('arbitrary-upload'),
    ]);
    const response = await request(app())
      .post('/api/documents/ingest')
      .set('X-Demo-Actor-Id', 'self-demo')
      .field('residentId', 'resident-a-medication')
      .field('documentType', 'prescription_label')
      .attach('file', unknownPng, {
        filename: 'arbitrary-label.png',
        contentType: 'image/png',
      })
      .expect(503);

    expect(response.body.error).toEqual({
      code: 'CAPTURE_PROCESSING_FAILED',
      message: 'The source was saved as a draft, but processing failed. It is safe to retry.',
      retryable: true,
    });
    expect(response.headers.location).toMatch(/^\/api\/captures\/drafts\//);
    const draftId = response.headers.location.split('/').at(-1);
    const draftResponse = await request(app())
      .get(response.headers.location)
      .set('X-Demo-Actor-Id', 'self-demo')
      .expect(200);
    expect(draftResponse.body.draft).toMatchObject({
      id: draftId,
      processingStatus: 'error',
      proposedClaims: { medications: [], instructions: [], labResults: [] },
    });
    expect(draftResponse.body.draft.rawText).toBe('');
  });

  it('deletes abandoned drafts and expires them after 24 hours', async () => {
    const first = await ingest('clean-after-visit.pdf').expect(201);
    const firstId = first.body.draft.id;
    await request(app())
      .delete(`/api/documents/drafts/${firstId}`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(204);
    await request(app())
      .get(`/api/documents/drafts/${firstId}`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(404);
    expect(fs.existsSync(path.join(config.storagePath, 'drafts', firstId))).toBe(false);

    const second = await ingest('clean-pharmacy-label.png', {
      documentType: 'prescription_label',
    }).expect(201);
    currentTime = new Date(FIXED_NOW.getTime() + 24 * 60 * 60 * 1000 + 1);
    await request(app())
      .get(`/api/documents/drafts/${second.body.draft.id}`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(404);
    expect(fs.existsSync(path.join(config.storagePath, 'drafts', second.body.draft.id))).toBe(false);
  });

  it('blocks an uncertain dose until it is corrected, then confirms atomically', async () => {
    const ingested = await ingest('uncertain-metoprolol-label.jpg', {
      residentId: 'resident-d-uncertainty',
      documentType: 'prescription_label',
    }).expect(201);
    const draft = ingested.body.draft as DocumentDraft;
    expect(draft.proposedClaims.medications[0].doseAsWritten).toBe('2? mg');

    const blocked = await request(app())
      .post(`/api/documents/drafts/${draft.id}/confirm`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .send(confirmationBody(draft))
      .expect(422);
    expect(blocked.body.error.code).toBe('UNCERTAIN_FIELDS_UNRESOLVED');
    expect(database.prepare('SELECT COUNT(*) AS count FROM documents').get()).toEqual({ count: 0 });

    const correctedClaims: ClaimSet = {
      ...draft.proposedClaims,
      medications: [{ ...draft.proposedClaims.medications[0], doseAsWritten: '25 mg' }],
    };
    const confirmed = await request(app())
      .post(`/api/documents/drafts/${draft.id}/confirm`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .send({
        ...confirmationBody(draft, correctedClaims),
        resolvedUncertainties: [
          { fieldPath: 'medications.0.doseAsWritten', correctedValue: '25 mg' },
        ],
      })
      .expect(201);

    expect(confirmed.body.document).toMatchObject({
      residentId: 'resident-d-uncertainty',
      extractionConfidence: 'uncertain',
      claims: {
        medications: [expect.objectContaining({ nameAsWritten: 'Metoprolol', doseAsWritten: '25 mg' })],
        instructions: [],
        labResults: [],
      },
    });
    expect(confirmed.body.document.sourceFileUrl).toContain('/uploads/confirmed/');
    expect(database.prepare('SELECT COUNT(*) AS count FROM document_drafts').get()).toEqual({ count: 0 });
    expect(database.prepare('SELECT COUNT(*) AS count FROM documents').get()).toEqual({ count: 1 });
    expect(
      database.prepare('SELECT COUNT(*) AS count FROM medication_claims').get()
    ).toEqual({ count: 1 });
    expect(
      fs.existsSync(
        path.join(
          config.storagePath,
          decodeURIComponent(confirmed.body.document.sourceFileUrl.replace('/uploads/', ''))
        )
      )
    ).toBe(true);

    const residentDocuments = await request(app())
      .get('/api/residents/resident-d-uncertainty/documents')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(200);
    expect(residentDocuments.body.documents).toHaveLength(1);
    expect(residentDocuments.body.documents[0].id).toBe(confirmed.body.document.id);

    const singleDocument = await request(app())
      .get(`/api/documents/${confirmed.body.document.id}`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(200);
    expect(singleDocument.body.document.claims.medications[0].doseAsWritten).toBe('25 mg');
    await request(app()).get(confirmed.body.document.sourceFileUrl).expect(200);
  });

  it('rolls back all records and restores the draft file when confirmation fails', async () => {
    const firstIngest = await ingest('clean-after-visit.pdf').expect(201);
    const firstDraft = firstIngest.body.draft as DocumentDraft;
    const firstConfirm = await request(app())
      .post(`/api/documents/drafts/${firstDraft.id}/confirm`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .send(confirmationBody(firstDraft))
      .expect(201);
    const existingClaimId = firstConfirm.body.document.claims.medications[0].id;

    const secondIngest = await ingest('clean-pharmacy-label.png', {
      documentType: 'prescription_label',
    }).expect(201);
    const secondDraft = secondIngest.body.draft as DocumentDraft;
    const collidingClaims: ClaimSet = {
      ...secondDraft.proposedClaims,
      medications: [{ ...secondDraft.proposedClaims.medications[0], id: existingClaimId }],
    };
    const failed = await request(app())
      .post(`/api/documents/drafts/${secondDraft.id}/confirm`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .send(confirmationBody(secondDraft, collidingClaims))
      .expect(500);
    expect(failed.body.error.code).toBe('CONFIRMATION_FAILED');
    expect(database.prepare('SELECT COUNT(*) AS count FROM documents').get()).toEqual({ count: 1 });
    expect(database.prepare('SELECT COUNT(*) AS count FROM document_drafts').get()).toEqual({ count: 1 });
    expect(fs.existsSync(path.join(config.storagePath, 'drafts', secondDraft.id))).toBe(true);
  });
});
