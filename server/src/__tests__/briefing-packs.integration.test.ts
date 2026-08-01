import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../app';
import type { AppConfig } from '../config';
import type { DocumentDraft, ObservationCategory } from '../contracts';
import { createDatabase } from '../db';

const FIXED_NOW = new Date('2026-07-31T10:00:00.000Z');
const RESIDENT_ID = 'resident-c-follow-up';

describe('source-backed care-conference briefing packs', () => {
  let temporaryDirectory: string;
  let database: DatabaseSync;
  let config: AppConfig;

  beforeEach(() => {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'care-circle-briefing-'));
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

  async function ingestTyped(
    actorId: string,
    text: string,
    date: string
  ): Promise<DocumentDraft> {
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
      .field('documentDateAsWritten', date)
      .expect(201);
    return response.body.draft as DocumentDraft;
  }

  async function confirmTyped(
    actorId: string,
    draft: DocumentDraft,
    category: ObservationCategory
  ) {
    const response = await request(app())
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
        })),
        resolvedUncertainties: [],
      })
      .expect(201);
    return response.body.document;
  }

  it('creates an immutable, cited screen snapshot and a readable local PDF', async () => {
    const confirmed = await confirmTyped(
      'specialist-dietitian-demo',
      await ingestTyped(
        'specialist-dietitian-demo',
        'Unplanned weight loss of 3.2 kg since the last care conference.',
        '1 July 2026'
      ),
      'nutrition_weight'
    );
    const draftOnly = await ingestTyped(
      'specialist-rn-demo',
      'This unconfirmed draft must not enter the briefing pack.',
      '20 July 2026'
    );

    const beforeReconciliation = await request(app())
      .post(`/api/residents/${RESIDENT_ID}/briefing-packs`)
      .set('X-Demo-Actor-Id', 'specialist-coordinator-demo')
      .expect(409);
    expect(beforeReconciliation.body.error.code).toBe(
      'CURRENT_RECONCILIATION_REQUIRED'
    );

    await request(app())
      .post(`/api/residents/${RESIDENT_ID}/reconcile`)
      .set('X-Demo-Actor-Id', 'specialist-coordinator-demo')
      .expect(201);
    const generated = await request(app())
      .post(`/api/residents/${RESIDENT_ID}/briefing-packs`)
      .set('X-Demo-Actor-Id', 'specialist-coordinator-demo')
      .expect(201);
    const pack = generated.body.briefingPack;

    expect(pack.snapshot).toMatchObject({
      resident: { id: RESIDENT_ID, displayName: 'George Patel' },
      inputDocumentIds: [confirmed.id],
      reconciliationRunId: expect.any(String),
      summaryNotice: expect.stringContaining('Not medical advice'),
      aiSummary: {
        overview: expect.stringContaining('confirmed, timestamped record entries'),
        positives: [],
        concerns: [expect.objectContaining({ citations: expect.any(Array) })],
        model: 'fixture-briefing-agent',
        generatedAt: FIXED_NOW.toISOString(),
      },
    });
    expect(JSON.stringify(pack.snapshot)).not.toContain(draftOnly.rawText);
    expect(pack.snapshot.openSignals).toEqual([
      expect.objectContaining({
        type: 'weight_loss_without_follow_up',
        evidence: [
          expect.objectContaining({
            documentId: confirmed.id,
            originalWording:
              'Unplanned weight loss of 3.2 kg since the last care conference.',
          }),
        ],
      }),
    ]);
    const briefingItems = [
      ...pack.snapshot.changesSincePreviousConference.items,
      ...pack.snapshot.disciplineSections.flatMap(
        (section: { items: unknown[] }) => section.items
      ),
      ...pack.snapshot.documentedMedicines,
      ...pack.snapshot.overdueAndUpcomingActions,
      ...pack.snapshot.questionsForTeam,
    ];
    for (const item of briefingItems) {
      expect(item.citations.length).toBeGreaterThan(0);
      expect(item.citations[0].documentId).toBe(confirmed.id);
    }

    const pdf = await request(app())
      .get(`/api/briefing-packs/${pack.id}/pdf`)
      .set('X-Demo-Actor-Id', 'specialist-coordinator-demo')
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect('Content-Type', /application\/pdf/)
      .expect(200);
    expect((pdf.body as Buffer).subarray(0, 4).toString('ascii')).toBe('%PDF');

    const later = await confirmTyped(
      'specialist-rn-demo',
      draftOnly,
      'symptoms_general'
    );
    const stored = await request(app())
      .get(`/api/briefing-packs/${pack.id}`)
      .set('X-Demo-Actor-Id', 'specialist-coordinator-demo')
      .expect(200);
    expect(stored.body.briefingPack.snapshot.inputDocumentIds).toEqual([confirmed.id]);
    expect(stored.body.briefingPack.snapshot.inputDocumentIds).not.toContain(later.id);
    await request(app())
      .post(`/api/residents/${RESIDENT_ID}/briefing-packs`)
      .set('X-Demo-Actor-Id', 'specialist-coordinator-demo')
      .expect(409);
  });

  it('enforces resident assignments for stored briefing packs', async () => {
    database
      .prepare(
        `INSERT INTO demo_actors (id, display_name, mode, discipline, created_at)
         VALUES ('unassigned-demo', 'Unauthorised visitor', 'self', NULL, ?)`
      )
      .run(FIXED_NOW.toISOString());
    const denied = await request(app())
      .get(`/api/residents/${RESIDENT_ID}/briefing-packs`)
      .set('X-Demo-Actor-Id', 'unassigned-demo')
      .expect(403);
    expect(denied.body.error.code).toBe('RESIDENT_ACCESS_DENIED');
  });
});
