import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../app';
import type { AppConfig } from '../config';
import type {
  CareInstructionClaim,
  ClaimSet,
  DocumentDraft,
  MedicationClaim,
} from '../contracts';
import { createDatabase } from '../db';
import { APIXABAN_IBUPROFEN_RULE } from '../db/seed';
import { fixturePath } from '../services/fixtureDocuments';
import type { ReconciliationExplanationGenerator } from '../services/reconciliation';

const FIXED_NOW = new Date('2026-07-31T10:00:00.000Z');

describe('resident reconciliation API', () => {
  let temporaryDirectory: string;
  let database: DatabaseSync;
  let config: AppConfig;

  beforeEach(() => {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'care-circle-reconciliation-'));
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

  function app(reconciliationExplanationGenerator?: ReconciliationExplanationGenerator) {
    return createApp({
      database,
      config,
      now: () => new Date(FIXED_NOW),
      reconciliationExplanationGenerator,
    });
  }

  function insertDocument(
    id: string,
    residentId: string,
    date: string,
    medications: MedicationClaim[] = [],
    instructions: CareInstructionClaim[] = []
  ) {
    database
      .prepare(
        `INSERT INTO documents (
          id, resident_id, created_by_actor_id, confirmed_by_actor_id, discipline,
          capture_kind, capture_context, media_duration_seconds, transcript_segments_json,
          document_type, provider_as_written, specialty_as_written,
          document_date_as_written, original_filename, mime_type, source_file_url,
          raw_text, extraction_confidence, provenance_json, revision,
          confirmed_at, created_at, updated_at
        ) VALUES (?, ?, 'specialist-rn-demo', 'specialist-rn-demo', 'registered_nurse',
          'document', 'care_document', NULL, '[]',
          'after_visit_summary', ?, 'Synthetic specialty', ?, ?, 'application/pdf',
          ?, 'Synthetic confirmed source', 'high', '[]', 1, ?, ?, ?)`
      )
      .run(
        id,
        residentId,
        `Provider ${id}`,
        date,
        `${id}.pdf`,
        `/uploads/confirmed/${id}/source.pdf`,
        FIXED_NOW.toISOString(),
        FIXED_NOW.toISOString(),
        FIXED_NOW.toISOString()
      );
    const insertMedication = database.prepare(
      `INSERT INTO medication_claims (
        id, document_id, name_as_written, normalized_name, dose_as_written,
        route_as_written, frequency_as_written, timing_as_written,
        food_instruction_as_written, status, indication_as_written,
        prescriber_as_written, confidence, source_page, source_block_ids_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const claim of medications) {
      insertMedication.run(
        claim.id,
        id,
        claim.nameAsWritten,
        claim.normalizedName,
        claim.doseAsWritten,
        claim.routeAsWritten,
        claim.frequencyAsWritten,
        claim.timingAsWritten,
        claim.foodInstructionAsWritten,
        claim.status,
        claim.indicationAsWritten,
        claim.prescriberAsWritten,
        claim.confidence,
        claim.sourcePage,
        JSON.stringify(claim.sourceBlockIds)
      );
    }
    const insertInstruction = database.prepare(
      `INSERT INTO care_instruction_claims (
        id, document_id, instruction_as_written, category, state,
        due_date_as_written, due_date_iso, responsible_party_as_written,
        confidence, source_page, source_block_ids_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const claim of instructions) {
      insertInstruction.run(
        claim.id,
        id,
        claim.instructionAsWritten,
        claim.category,
        claim.state,
        claim.dueDateAsWritten,
        claim.dueDateIso,
        claim.responsiblePartyAsWritten,
        claim.confidence,
        claim.sourcePage,
        JSON.stringify(claim.sourceBlockIds)
      );
    }
  }

  function medication(
    id: string,
    nameAsWritten: string,
    doseAsWritten: string
  ): MedicationClaim {
    return {
      id,
      nameAsWritten,
      normalizedName: nameAsWritten.toLocaleLowerCase(),
      doseAsWritten,
      routeAsWritten: 'oral',
      frequencyAsWritten: 'once daily',
      timingAsWritten: null,
      foodInstructionAsWritten: null,
      status: 'continue',
      indicationAsWritten: null,
      prescriberAsWritten: 'Synthetic clinician',
      confidence: 'high',
      sourcePage: 0,
      sourceBlockIds: [`block-${id}`],
    };
  }

  function instruction(
    id: string,
    text: string,
    dueDateAsWritten: string,
    dueDateIso: string
  ): CareInstructionClaim {
    return {
      id,
      instructionAsWritten: text,
      category: 'test',
      state: 'planned',
      dueDateAsWritten,
      dueDateIso,
      responsiblePartyAsWritten: 'Patient or caregiver',
      confidence: 'high',
      sourcePage: 0,
      sourceBlockIds: [`block-${id}`],
    };
  }

  it('returns exactly the planted Case A dose and interaction flags with rule provenance', async () => {
    insertDocument('case-a-source-one', 'resident-a-medication', '1 July 2026', [
      medication('case-a-apixaban-5', 'Apixaban', '5 mg'),
    ]);
    insertDocument('case-a-source-two', 'resident-a-medication', '5 July 2026', [
      medication('case-a-apixaban-2-5', 'Apixaban', '2.5 mg'),
    ]);
    insertDocument('case-a-source-three', 'resident-a-medication', '10 July 2026', [
      medication('case-a-ibuprofen', 'Ibuprofen', '200 mg'),
    ]);

    const reconciled = await request(app())
      .post('/api/residents/resident-a-medication/reconcile')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(201);
    expect(reconciled.body.reconciliation).toMatchObject({
      residentId: 'resident-a-medication',
      model: 'fixture-reconciliation-v1',
      evaluationDate: '2026-07-31',
    });
    expect(
      reconciled.body.reconciliation.flags.map((flag: { type: string }) => flag.type)
    ).toEqual(['possible_interaction', 'different_dose']);

    const interaction = reconciled.body.reconciliation.flags[0];
    expect(interaction).toMatchObject({
      headline: 'Possible interaction to confirm',
      documentIds: [
        'case-a-source-one',
        'case-a-source-three',
        'case-a-source-two',
      ],
      claimIds: ['case-a-apixaban-2-5', 'case-a-apixaban-5', 'case-a-ibuprofen'],
      interactionRuleId: APIXABAN_IBUPROFEN_RULE.id,
      interactionRule: {
        id: APIXABAN_IBUPROFEN_RULE.id,
        sourceTitle: APIXABAN_IBUPROFEN_RULE.sourceTitle,
        sourceUrl: APIXABAN_IBUPROFEN_RULE.sourceUrl,
        sourceVersion: APIXABAN_IBUPROFEN_RULE.sourceVersion,
      },
    });
    expect(interaction.questionToAsk).toContain('doctor or pharmacist');
    expect(interaction.evidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          documentId: 'case-a-source-one',
          claimId: 'case-a-apixaban-5',
          discipline: 'registered_nurse',
          originalWording: expect.stringContaining('Apixaban'),
          sourceBlockIds: ['block-case-a-apixaban-5'],
        }),
        expect.objectContaining({
          documentId: 'case-a-source-three',
          claimId: 'case-a-ibuprofen',
          originalWording: expect.stringContaining('Ibuprofen'),
        }),
      ])
    );

    const summary = await request(app())
      .get('/api/residents/resident-a-medication/summary')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(200);
    expect(summary.body.summary).toMatchObject({
      reconciliationStatus: 'complete',
      checklistItems: [],
    });
    expect(summary.body.summary.documentedMedications).toHaveLength(3);
    expect(summary.body.summary.flags).toHaveLength(2);

    const reviewed = await request(app())
      .patch(`/api/reconciliation-flags/${interaction.id}`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .send({ status: 'reviewed' })
      .expect(200);
    expect(reviewed.body.flag).toMatchObject({
      id: interaction.id,
      status: 'reviewed',
    });
    const activity = database
      .prepare(
        `SELECT action, actor_id AS actorId
         FROM activity_log
         WHERE target_id = ?`
      )
      .get(interaction.id);
    expect(activity).toEqual({
      action: 'reconciliation_flag_reviewed',
      actorId: 'specialist-rn-demo',
    });

    await request(app())
      .post('/api/residents/resident-a-medication/reconcile')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(201);
    const resident = await request(app())
      .get('/api/residents/resident-a-medication')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(200);
    expect(resident.body.resident.openFlagCount).toBe(2);
    expect(database.prepare('SELECT COUNT(*) AS count FROM reconciliation_runs').get()).toEqual({
      count: 2,
    });
  });

  it('returns no major conflict for Case B and keeps source-derived checklist items', async () => {
    insertDocument(
      'case-b-source-one',
      'resident-b-translation',
      '18 June 2026',
      [medication('case-b-metformin', 'Metformin', '500 mg')],
      [
        instruction(
          'case-b-appointment',
          'Book a GP appointment by 5 August 2026.',
          '5 August 2026',
          '2026-08-05'
        ),
      ]
    );
    insertDocument('case-b-source-two', 'resident-b-translation', '20 June 2026', [
      medication('case-b-atorvastatin', 'Atorvastatin', '20 mg'),
    ]);

    const reconciled = await request(app())
      .post('/api/residents/resident-b-translation/reconcile')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(201);
    expect(reconciled.body.reconciliation.flags).toEqual([]);

    const summary = await request(app())
      .get('/api/residents/resident-b-translation/summary')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(200);
    expect(summary.body.summary.checklistItems).toEqual([
      expect.objectContaining({
        claimId: 'case-b-appointment',
        documentId: 'case-b-source-one',
        text: 'Book a GP appointment by 5 August 2026.',
      }),
    ]);
  });

  it('flags Case C overdue follow-up using the injected 31 July 2026 clock', async () => {
    insertDocument(
      'case-c-source-one',
      'resident-c-follow-up',
      '1 July 2026',
      [],
      [
        instruction(
          'case-c-blood-test',
          'Blood test due 15 July 2026.',
          '15 July 2026',
          '2026-07-15'
        ),
      ]
    );
    insertDocument('case-c-source-two', 'resident-c-follow-up', '20 July 2026');

    const reconciled = await request(app())
      .post('/api/residents/resident-c-follow-up/reconcile')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(201);
    expect(reconciled.body.reconciliation.flags).toEqual([
      expect.objectContaining({
        type: 'missing_follow_up',
        documentIds: ['case-c-source-one', 'case-c-source-two'],
        claimIds: ['case-c-blood-test'],
      }),
    ]);
    const summary = await request(app())
      .get('/api/residents/resident-c-follow-up/summary')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(200);
    expect(summary.body.summary.evaluationDate).toBe('2026-07-31');
    expect(summary.body.summary.checklistItems).toEqual([]);
  });

  it('blocks Case D until its uncertain OCR dose is corrected and confirmed', async () => {
    const ingested = await request(app())
      .post('/api/documents/ingest')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .field('residentId', 'resident-d-uncertainty')
      .field('documentType', 'prescription_label')
      .field('providerAsWritten', 'Demo Pharmacy')
      .field('specialtyAsWritten', 'Pharmacy')
      .field('documentDateAsWritten', '1 July 2026')
      .attach('file', fixturePath('uncertain-metoprolol-label.jpg'))
      .expect(201);
    const draft = ingested.body.draft as DocumentDraft;

    const blocked = await request(app())
      .post('/api/residents/resident-d-uncertainty/reconcile')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(409);
    expect(blocked.body.error.code).toBe('UNCERTAIN_SOURCE_UNRESOLVED');
    expect(database.prepare('SELECT COUNT(*) AS count FROM reconciliation_runs').get()).toEqual({
      count: 0,
    });

    const correctedClaims: ClaimSet = {
      ...draft.proposedClaims,
      medications: [{ ...draft.proposedClaims.medications[0], doseAsWritten: '25 mg' }],
    };
    await request(app())
      .post(`/api/documents/drafts/${draft.id}/confirm`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .send({
        metadata: {
          documentType: draft.documentType,
          providerAsWritten: draft.providerAsWritten,
          specialtyAsWritten: draft.specialtyAsWritten,
          documentDateAsWritten: draft.documentDateAsWritten,
        },
        claims: correctedClaims,
        resolvedUncertainties: [
          { fieldPath: 'medications.0.doseAsWritten', correctedValue: '25 mg' },
        ],
      })
      .expect(201);

    const reconciled = await request(app())
      .post('/api/residents/resident-d-uncertainty/reconcile')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(201);
    expect(reconciled.body.reconciliation.flags).toEqual([]);
  });

  it('does not persist a partial run after two unsafe explanation failures', async () => {
    insertDocument('failure-source-one', 'resident-a-medication', '1 July 2026', [
      medication('failure-claim-one', 'Metoprolol', '25 mg'),
    ]);
    insertDocument('failure-source-two', 'resident-a-medication', '2 July 2026', [
      medication('failure-claim-two', 'Metoprolol', '50 mg'),
    ]);
    config.fixtureMode = false;
    config.mistralApiKey = 'synthetic-test-key';
    let calls = 0;
    const unsafeGenerator: ReconciliationExplanationGenerator = async (input) => {
      calls += 1;
      return {
        items: input.candidates.map((candidate) => ({
          candidateId: candidate.id,
          explanation: 'You should stop this medicine.',
          questionToAsk: 'What next?',
        })),
      };
    };

    const failed = await request(app(unsafeGenerator))
      .post('/api/residents/resident-a-medication/reconcile')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(503);
    expect(calls).toBe(2);
    expect(failed.body.error).toEqual({
      code: 'RECONCILIATION_FAILED',
      message: 'The record comparison could not be completed safely. It is safe to retry.',
      retryable: true,
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM reconciliation_runs').get()).toEqual({
      count: 0,
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM reconciliation_flags').get()).toEqual({
      count: 0,
    });
  });

  it('uses the run index and returns stable errors for inaccessible or empty residents', async () => {
    const missing = await request(app())
      .post('/api/residents/not-a-resident/reconcile')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(403);
    expect(missing.body.error.code).toBe('RESIDENT_ACCESS_DENIED');
    const empty = await request(app())
      .post('/api/residents/resident-a-medication/reconcile')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(422);
    expect(empty.body.error.code).toBe('NO_CONFIRMED_DOCUMENTS');

    const plan = database
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT *
         FROM reconciliation_flags
         WHERE run_id = ?`
      )
      .all('run-id') as Array<{ detail: string }>;
    expect(plan.some((row) => row.detail.includes('idx_reconciliation_flags_run'))).toBe(true);
  });

  it('validates flag changes and enforces resident assignment access', async () => {
    insertDocument('status-source-one', 'resident-a-medication', '1 July 2026', [
      medication('status-dose-one', 'Metoprolol', '25 mg'),
    ]);
    insertDocument('status-source-two', 'resident-a-medication', '2 July 2026', [
      medication('status-dose-two', 'Metoprolol', '50 mg'),
    ]);
    const reconciled = await request(app())
      .post('/api/residents/resident-a-medication/reconcile')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(201);
    const flagId = reconciled.body.reconciliation.flags[0].id;

    const invalid = await request(app())
      .patch(`/api/reconciliation-flags/${flagId}`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .send({ status: 'verified' })
      .expect(400);
    expect(invalid.body.error.code).toBe('INVALID_RECONCILIATION_FLAG_STATUS');

    const denied = await request(app())
      .patch(`/api/reconciliation-flags/${flagId}`)
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .send({ status: 'dismissed' })
      .expect(403);
    expect(denied.body.error.code).toBe('RESIDENT_ACCESS_DENIED');
  });
});
