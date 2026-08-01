import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../app';
import type { AppConfig } from '../config';
import type {
  Discipline,
  DocumentDraft,
  ObservationCategory,
} from '../contracts';
import { createDatabase } from '../db';
import { fixturePath } from '../services/fixtureDocuments';

const FIXED_NOW = new Date('2026-07-31T10:00:00.000Z');
const RESIDENT_ID = 'resident-d-uncertainty';

const SPECIALISTS: Array<{
  actorId: string;
  discipline: Discipline;
  category: ObservationCategory;
  text: string;
}> = [
  {
    actorId: 'specialist-rn-demo',
    discipline: 'registered_nurse',
    category: 'symptoms_general',
    text: 'Left knee sore after lunch.',
  },
  {
    actorId: 'specialist-gp-demo',
    discipline: 'general_practice',
    category: 'appointments_referrals',
    text: 'Review booked for 8 August 2026.',
  },
  {
    actorId: 'specialist-dietitian-demo',
    discipline: 'dietetics',
    category: 'nutrition_weight',
    text: 'Weight recorded as 63.4 kg.',
  },
  {
    actorId: 'specialist-physio-demo',
    discipline: 'physiotherapy',
    category: 'mobility_falls',
    text: 'Walked 20 m with usual frame.',
  },
];

describe('discipline-organised resident case file', () => {
  let temporaryDirectory: string;
  let database: DatabaseSync;
  let config: AppConfig;

  beforeEach(() => {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'care-circle-case-file-'));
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

  async function ingestTyped(actorId: string, text: string): Promise<DocumentDraft> {
    const response = await request(app())
      .post('/api/captures/ingest')
      .set('X-Demo-Actor-Id', actorId)
      .field('residentId', RESIDENT_ID)
      .field('captureKind', 'typed')
      .field('captureContext', 'typed_observation')
      .field('typedText', text)
      .field('documentType', 'other')
      .field('providerAsWritten', 'Banksia facility')
      .field('specialtyAsWritten', '')
      .field('documentDateAsWritten', '31 July 2026')
      .expect(201);
    return response.body.draft as DocumentDraft;
  }

  async function confirmTyped(
    actorId: string,
    draft: DocumentDraft,
    category: ObservationCategory
  ) {
    return request(app())
      .post(`/api/captures/drafts/${draft.id}/confirm`)
      .set('X-Demo-Actor-Id', actorId)
      .send({
        correctedRawText: draft.rawText,
        metadata: {
          documentType: draft.documentType,
          providerAsWritten: draft.providerAsWritten,
          specialtyAsWritten: draft.specialtyAsWritten,
          documentDateAsWritten: draft.documentDateAsWritten,
        },
        claims: draft.proposedClaims,
        observations: draft.proposedObservations.map((observation) => ({
          ...observation,
          category,
          observedDateAsWritten: '31 July 2026',
        })),
        resolvedUncertainties: [],
      })
      .expect(201);
  }

  it('contains only confirmed entries with exact source and staff provenance', async () => {
    const unconfirmed = await ingestTyped(
      'specialist-rn-demo',
      'This draft must not appear in the case file.'
    );

    for (const specialist of SPECIALISTS) {
      const draft = await ingestTyped(specialist.actorId, specialist.text);
      await confirmTyped(specialist.actorId, draft, specialist.category);
    }

    const response = await request(app())
      .get(`/api/residents/${RESIDENT_ID}/case-file`)
      .set('X-Demo-Actor-Id', 'specialist-coordinator-demo')
      .expect(200);
    expect(response.body.caseFile.residentId).toBe(RESIDENT_ID);
    expect(response.body.caseFile.entries).toHaveLength(4);
    expect(JSON.stringify(response.body.caseFile)).not.toContain(unconfirmed.rawText);

    for (const specialist of SPECIALISTS) {
      const entry = response.body.caseFile.entries.find(
        (item: { discipline: Discipline }) => item.discipline === specialist.discipline
      );
      expect(entry).toMatchObject({
        entryType: 'observation',
        category: specialist.category,
        originalWording: specialist.text,
        observedDateAsWritten: '31 July 2026',
        discipline: specialist.discipline,
        authorId: specialist.actorId,
        confidence: 'high',
        sourceBlockIds: ['typed-observation-1'],
        sourceStartSeconds: null,
        sourceEndSeconds: null,
      });
      expect(
        database
          .prepare('SELECT 1 FROM documents WHERE id = ? AND resident_id = ?')
          .get(entry.captureId, RESIDENT_ID)
      ).toBeDefined();
    }
  });

  it.each(SPECIALISTS)(
    'filters confirmed entries to $discipline',
    async ({ actorId, discipline, category, text }) => {
      for (const specialist of SPECIALISTS) {
        const draft = await ingestTyped(specialist.actorId, specialist.text);
        await confirmTyped(specialist.actorId, draft, specialist.category);
      }
      const response = await request(app())
        .get(`/api/residents/${RESIDENT_ID}/case-file`)
        .query({ discipline })
        .set('X-Demo-Actor-Id', actorId)
        .expect(200);
      expect(response.body.caseFile.entries).toEqual([
        expect.objectContaining({
          discipline,
          category,
          originalWording: text,
        }),
      ]);
    }
  );

  it('rejects invalid filters and residents outside the selected assignment', async () => {
    const invalid = await request(app())
      .get(`/api/residents/${RESIDENT_ID}/case-file?discipline=occupational_therapy`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(400);
    expect(invalid.body.error).toEqual({
      code: 'INVALID_DISCIPLINE_FILTER',
      message: 'Choose a supported care discipline.',
      retryable: false,
    });

    database
      .prepare(
        `INSERT INTO demo_actors (id, display_name, mode, discipline, created_at)
         VALUES ('unassigned-case-file-demo', 'Unauthorised visitor', 'self', NULL, ?)`
      )
      .run(FIXED_NOW.toISOString());
    const denied = await request(app())
      .get(`/api/residents/${RESIDENT_ID}/case-file`)
      .set('X-Demo-Actor-Id', 'unassigned-case-file-demo')
      .expect(403);
    expect(denied.body.error.code).toBe('RESIDENT_ACCESS_DENIED');
  });

  it('links corrected voice wording to its audio timestamp without retaining an uncertain value', async () => {
    const ingested = await request(app())
      .post('/api/captures/ingest')
      .set('X-Demo-Actor-Id', 'specialist-dietitian-demo')
      .field('residentId', RESIDENT_ID)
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
    const corrected = 'Resident ate half lunch and drank 200 mL water.';

    await request(app())
      .post(`/api/captures/drafts/${draft.id}/confirm`)
      .set('X-Demo-Actor-Id', 'specialist-dietitian-demo')
      .send({
        correctedRawText: corrected,
        metadata: {
          documentType: draft.documentType,
          providerAsWritten: draft.providerAsWritten,
          specialtyAsWritten: draft.specialtyAsWritten,
          documentDateAsWritten: draft.documentDateAsWritten,
        },
        claims: draft.proposedClaims,
        observations: draft.proposedObservations,
        resolvedUncertainties: [{ fieldPath: 'rawText', correctedValue: corrected }],
      })
      .expect(201);

    const response = await request(app())
      .get(`/api/residents/${RESIDENT_ID}/case-file?discipline=dietetics`)
      .set('X-Demo-Actor-Id', 'specialist-dietitian-demo')
      .expect(200);
    expect(response.body.caseFile.entries).toEqual([
      expect.objectContaining({
        originalWording: corrected,
        valueAsWritten: null,
        discipline: 'dietetics',
        sourceBlockIds: ['transcript-segment-1'],
        sourceStartSeconds: 0,
        sourceEndSeconds: 1,
      }),
    ]);
    expect(JSON.stringify(response.body.caseFile)).not.toContain('20?');
  });
});
