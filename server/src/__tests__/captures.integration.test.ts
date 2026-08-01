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

const FIXED_NOW = new Date('2026-07-31T10:00:00.000Z');
const ACTOR = 'specialist-rn-demo';

describe('in-the-moment capture API', () => {
  let temporaryDirectory: string;
  let database: DatabaseSync;
  let config: AppConfig;

  beforeEach(() => {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'care-circle-captures-'));
    config = {
      port: 0,
      databasePath: path.join(temporaryDirectory, 'care-circle.sqlite'),
      storagePath: path.join(temporaryDirectory, 'uploads'),
      fixtureMode: true,
      models: {
        ocr: 'mistral-ocr-latest',
        vision: 'pixtral-large-latest',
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

  function app() {
    return createApp({ database, config, now: () => new Date(FIXED_NOW) });
  }

  function metadata(draft: DocumentDraft) {
    return {
      documentType: draft.documentType,
      providerAsWritten: draft.providerAsWritten,
      specialtyAsWritten: draft.specialtyAsWritten,
      documentDateAsWritten: draft.documentDateAsWritten,
    };
  }

  it('processes a photographed handwritten observation with staff provenance', async () => {
    const response = await request(app())
      .post('/api/captures/ingest')
      .set('X-Demo-Actor-Id', ACTOR)
      .field('residentId', 'resident-d-uncertainty')
      .field('captureKind', 'photo')
      .field('captureContext', 'handwritten_note')
      .field('documentType', 'other')
      .field('providerAsWritten', 'Banksia facility')
      .field('specialtyAsWritten', '')
      .field('documentDateAsWritten', '31 July 2026')
      .attach('file', fixturePath('handwritten-rounds-note.png'))
      .expect(201);

    expect(response.body.draft).toMatchObject({
      residentId: 'resident-d-uncertainty',
      createdByActorId: ACTOR,
      discipline: 'registered_nurse',
      captureKind: 'photo',
      captureContext: 'handwritten_note',
      extractionConfidence: 'high',
      transcriptSegments: [],
    });
    expect(response.body.draft.rawText).toContain('Left knee sore after physio.');
    expect(response.body.draft.provenance).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ blockId: 'handwriting-observation-2' }),
      ])
    );
  });

  it('blocks a low-confidence Voxtral fixture until the transcript is corrected', async () => {
    const ingested = await request(app())
      .post('/api/captures/ingest')
      .set('X-Demo-Actor-Id', ACTOR)
      .field('residentId', 'resident-d-uncertainty')
      .field('captureKind', 'voice')
      .field('captureContext', 'voice_memo')
      .field('mediaDurationSeconds', '1')
      .field('documentType', 'other')
      .field('providerAsWritten', 'Banksia facility')
      .field('specialtyAsWritten', '')
      .field('documentDateAsWritten', '31 July 2026')
      .attach('file', fixturePath('uncertain-hydration-memo.wav'))
      .expect(201);
    const draft = ingested.body.draft as DocumentDraft;
    expect(draft).toMatchObject({
      captureKind: 'voice',
      captureContext: 'voice_memo',
      mediaDurationSeconds: 1,
      extractionConfidence: 'uncertain',
      rawText: 'Resident ate half lunch and drank 20? mL water.',
      transcriptSegments: [
        expect.objectContaining({
          id: 'transcript-segment-1',
          startSeconds: 0,
          endSeconds: 1,
          confidence: 0.54,
        }),
      ],
    });

    const blocked = await request(app())
      .post(`/api/captures/drafts/${draft.id}/confirm`)
      .set('X-Demo-Actor-Id', ACTOR)
      .send({
        correctedRawText: draft.rawText,
        metadata: metadata(draft),
        claims: draft.proposedClaims,
        resolvedUncertainties: [],
      })
      .expect(422);
    expect(blocked.body.error.code).toBe('UNCERTAIN_FIELDS_UNRESOLVED');

    const correctedRawText = 'Resident ate half lunch and drank 200 mL water.';
    const confirmed = await request(app())
      .post(`/api/captures/drafts/${draft.id}/confirm`)
      .set('X-Demo-Actor-Id', ACTOR)
      .send({
        correctedRawText,
        metadata: metadata(draft),
        claims: draft.proposedClaims,
        resolvedUncertainties: [
          { fieldPath: 'rawText', correctedValue: correctedRawText },
        ],
      })
      .expect(201);
    expect(confirmed.body.document).toMatchObject({
      rawText: correctedRawText,
      captureKind: 'voice',
      discipline: 'registered_nurse',
    });
    expect(confirmed.body.document.transcriptSegments[0].text).toContain('20? mL');
    expect(database.prepare('SELECT COUNT(*) AS count FROM document_drafts').get()).toEqual({
      count: 0,
    });
  });

  it('accepts a typed observation without a source file', async () => {
    const response = await request(app())
      .post('/api/captures/ingest')
      .set('X-Demo-Actor-Id', ACTOR)
      .field('residentId', 'resident-a-medication')
      .field('captureKind', 'typed')
      .field('captureContext', 'typed_observation')
      .field('typedText', 'Resident walked to breakfast using their usual frame.')
      .field('documentType', 'other')
      .field('providerAsWritten', '')
      .field('specialtyAsWritten', '')
      .field('documentDateAsWritten', '31 July 2026')
      .expect(201);
    expect(response.body.draft).toMatchObject({
      originalFilename: 'typed-observation.txt',
      mimeType: 'text/plain',
      rawText: 'Resident walked to breakfast using their usual frame.',
      captureKind: 'typed',
      extractionConfidence: 'high',
    });
  });

  it('validates media routing and the short voice-memo limit', async () => {
    const mismatch = await request(app())
      .post('/api/captures/ingest')
      .set('X-Demo-Actor-Id', ACTOR)
      .field('residentId', 'resident-a-medication')
      .field('captureKind', 'photo')
      .field('captureContext', 'whiteboard')
      .field('documentType', 'other')
      .attach('file', fixturePath('clean-after-visit.pdf'))
      .expect(415);
    expect(mismatch.body.error.code).toBe('CAPTURE_KIND_MISMATCH');

    const tooLong = await request(app())
      .post('/api/captures/ingest')
      .set('X-Demo-Actor-Id', ACTOR)
      .field('residentId', 'resident-a-medication')
      .field('captureKind', 'voice')
      .field('captureContext', 'voice_memo')
      .field('mediaDurationSeconds', '61')
      .field('documentType', 'other')
      .attach('file', fixturePath('uncertain-hydration-memo.wav'))
      .expect(413);
    expect(tooLong.body.error.code).toBe('AUDIO_LIMIT_EXCEEDED');

    const oversizedWav = Buffer.alloc(10 * 1024 * 1024 + 1);
    oversizedWav.write('RIFF', 0, 'ascii');
    oversizedWav.write('WAVE', 8, 'ascii');
    const tooLarge = await request(app())
      .post('/api/captures/ingest')
      .set('X-Demo-Actor-Id', ACTOR)
      .field('residentId', 'resident-a-medication')
      .field('captureKind', 'voice')
      .field('captureContext', 'voice_memo')
      .field('mediaDurationSeconds', '10')
      .field('documentType', 'other')
      .attach('file', oversizedWav, {
        filename: 'oversized.wav',
        contentType: 'audio/wav',
      })
      .expect(413);
    expect(tooLarge.body.error.code).toBe('AUDIO_LIMIT_EXCEEDED');
  });

  it('rejects a capture for a resident outside the selected assignment', async () => {
    const denied = await request(app())
      .post('/api/captures/ingest')
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .field('residentId', 'resident-a-medication')
      .field('captureKind', 'typed')
      .field('captureContext', 'typed_observation')
      .field('typedText', 'Synthetic observation.')
      .field('documentType', 'other')
      .expect(403);
    expect(denied.body.error.code).toBe('RESIDENT_ACCESS_DENIED');
    expect(database.prepare('SELECT COUNT(*) AS count FROM document_drafts').get()).toEqual({
      count: 0,
    });
  });
});
