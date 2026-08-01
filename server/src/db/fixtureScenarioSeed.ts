import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import type {
  ClaimSet,
  Discipline,
  ObservationClaim,
  Provenance,
} from '../contracts';
import {
  findFixtureDocument,
  fixturePath,
  type FixtureExtraction,
} from '../services/fixtureDocuments';
import { APIXABAN_IBUPROFEN_RULE } from './seed';

const SEEDED_AT = '2026-07-31T00:00:00.000Z';

interface DocumentSeed {
  id: string;
  residentId: string;
  actorId: string;
  discipline: Discipline;
  filename: string;
  mimeType: string;
  documentType: 'discharge_summary' | 'prescription_label';
  captureKind: 'document' | 'photo';
  provider: string;
  specialty: string;
  dateAsWritten: string;
  confirmedAt: string;
}

const DOCUMENT_SEEDS: readonly DocumentSeed[] = [
  {
    id: 'demo-a-apixaban-5',
    residentId: 'resident-a-medication',
    actorId: 'specialist-gp-demo',
    discipline: 'general_practice',
    filename: 'case-a-apixaban-5-label.png',
    mimeType: 'image/png',
    documentType: 'prescription_label',
    captureKind: 'photo',
    provider: 'GP record',
    specialty: 'General practice',
    dateAsWritten: '1 July 2026',
    confirmedAt: '2026-07-01T09:00:00.000Z',
  },
  {
    id: 'demo-a-apixaban-2-5',
    residentId: 'resident-a-medication',
    actorId: 'specialist-pharmacist-demo',
    discipline: 'pharmacy',
    filename: 'case-a-apixaban-2-5-label.png',
    mimeType: 'image/png',
    documentType: 'prescription_label',
    captureKind: 'photo',
    provider: 'Pharmacy record',
    specialty: 'Pharmacy',
    dateAsWritten: '5 July 2026',
    confirmedAt: '2026-07-05T09:00:00.000Z',
  },
  {
    id: 'demo-a-ibuprofen',
    residentId: 'resident-a-medication',
    actorId: 'specialist-gp-demo',
    discipline: 'general_practice',
    filename: 'case-a-ibuprofen-label.png',
    mimeType: 'image/png',
    documentType: 'prescription_label',
    captureKind: 'photo',
    provider: 'GP record',
    specialty: 'General practice',
    dateAsWritten: '10 July 2026',
    confirmedAt: '2026-07-10T09:00:00.000Z',
  },
  {
    id: 'demo-b-discharge',
    residentId: 'resident-b-translation',
    actorId: 'specialist-gp-demo',
    discipline: 'general_practice',
    filename: 'clean-discharge.docx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    documentType: 'discharge_summary',
    captureKind: 'document',
    provider: 'Harbour Hospital',
    specialty: 'General medicine',
    dateAsWritten: '18 June 2026',
    confirmedAt: '2026-06-18T09:00:00.000Z',
  },
  {
    id: 'demo-b-pharmacy',
    residentId: 'resident-b-translation',
    actorId: 'specialist-pharmacist-demo',
    discipline: 'pharmacy',
    filename: 'clean-pharmacy-label.png',
    mimeType: 'image/png',
    documentType: 'prescription_label',
    captureKind: 'photo',
    provider: 'Demo Pharmacy',
    specialty: 'Pharmacy',
    dateAsWritten: '20 June 2026',
    confirmedAt: '2026-06-20T09:00:00.000Z',
  },
] as const;

function copyFixtureSource(
  storagePath: string,
  relativeDirectory: string,
  filename: string
): string {
  const targetDirectory = path.join(storagePath, relativeDirectory);
  fs.mkdirSync(targetDirectory, { recursive: true });
  fs.copyFileSync(fixturePath(filename), path.join(targetDirectory, filename));
  return `/uploads/${relativeDirectory}/${filename}`;
}

function writeTypedSource(
  storagePath: string,
  documentId: string,
  text: string
): string {
  const relativeDirectory = `confirmed/${documentId}`;
  const targetDirectory = path.join(storagePath, relativeDirectory);
  fs.mkdirSync(targetDirectory, { recursive: true });
  fs.writeFileSync(path.join(targetDirectory, 'typed-observation.txt'), text, 'utf8');
  return `/uploads/${relativeDirectory}/typed-observation.txt`;
}

function insertClaims(
  database: DatabaseSync,
  documentId: string,
  claims: ClaimSet,
  observations: ObservationClaim[]
): void {
  const insertMedication = database.prepare(
    `INSERT INTO medication_claims (
      id, document_id, name_as_written, normalized_name, dose_as_written,
      route_as_written, frequency_as_written, timing_as_written,
      food_instruction_as_written, status, indication_as_written,
      prescriber_as_written, confidence, source_page, source_block_ids_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const claim of claims.medications) {
    insertMedication.run(
      claim.id,
      documentId,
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
  for (const claim of claims.instructions) {
    insertInstruction.run(
      claim.id,
      documentId,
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

  const insertLabResult = database.prepare(
    `INSERT INTO lab_result_claims (
      id, document_id, test_name_as_written, value_as_written, unit_as_written,
      reference_range_as_written, collection_date_as_written, confidence,
      source_page, source_block_ids_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const claim of claims.labResults) {
    insertLabResult.run(
      claim.id,
      documentId,
      claim.testNameAsWritten,
      claim.valueAsWritten,
      claim.unitAsWritten,
      claim.referenceRangeAsWritten,
      claim.collectionDateAsWritten,
      claim.confidence,
      claim.sourcePage,
      JSON.stringify(claim.sourceBlockIds)
    );
  }

  const insertObservation = database.prepare(
    `INSERT INTO observation_claims (
      id, document_id, category, text_as_written, value_as_written,
      unit_as_written, observed_date_as_written, confidence,
      source_page, source_block_ids_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const observation of observations) {
    insertObservation.run(
      observation.id,
      documentId,
      observation.category,
      observation.textAsWritten,
      observation.valueAsWritten,
      observation.unitAsWritten,
      observation.observedDateAsWritten,
      observation.confidence,
      observation.sourcePage,
      JSON.stringify(observation.sourceBlockIds)
    );
  }
}

function insertDocument(
  database: DatabaseSync,
  storagePath: string,
  seed: DocumentSeed,
  extraction: FixtureExtraction
): void {
  const sourceFileUrl = copyFixtureSource(
    storagePath,
    `confirmed/${seed.id}`,
    seed.filename
  );
  database
    .prepare(
      `INSERT INTO documents (
        id, resident_id, created_by_actor_id, confirmed_by_actor_id, discipline,
        capture_kind, capture_context, media_duration_seconds,
        transcript_segments_json, document_type, provider_as_written,
        specialty_as_written, document_date_as_written, original_filename,
        mime_type, source_file_url, raw_text, extraction_confidence,
        provenance_json, revision, confirmed_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'medication_chart', NULL, '[]', ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, 1, ?, ?, ?)`
    )
    .run(
      seed.id,
      seed.residentId,
      seed.actorId,
      seed.actorId,
      seed.discipline,
      seed.captureKind,
      seed.documentType,
      seed.provider,
      seed.specialty,
      seed.dateAsWritten,
      seed.filename,
      seed.mimeType,
      sourceFileUrl,
      extraction.rawText,
      extraction.extractionConfidence,
      JSON.stringify(extraction.provenance),
      seed.confirmedAt,
      seed.confirmedAt,
      seed.confirmedAt
    );
  insertClaims(
    database,
    seed.id,
    extraction.claims,
    extraction.observations ?? []
  );
}

function insertTypedObservation(
  database: DatabaseSync,
  storagePath: string,
  options: {
    id: string;
    actorId: string;
    discipline: Discipline;
    text: string;
    category: ObservationClaim['category'];
    dateAsWritten: string;
    confirmedAt: string;
  }
): void {
  const sourceFileUrl = writeTypedSource(storagePath, options.id, options.text);
  database
    .prepare(
      `INSERT INTO documents (
        id, resident_id, created_by_actor_id, confirmed_by_actor_id, discipline,
        capture_kind, capture_context, media_duration_seconds,
        transcript_segments_json, document_type, provider_as_written,
        specialty_as_written, document_date_as_written, original_filename,
        mime_type, source_file_url, raw_text, extraction_confidence,
        provenance_json, revision, confirmed_at, created_at, updated_at
      ) VALUES (?, 'resident-c-follow-up', ?, ?, ?, 'typed',
        'typed_observation', NULL, '[]', 'other', 'Banksia facility', NULL, ?,
        'typed-observation.txt', 'text/plain', ?, ?, 'high', '[]', 1, ?, ?, ?)`
    )
    .run(
      options.id,
      options.actorId,
      options.actorId,
      options.discipline,
      options.dateAsWritten,
      sourceFileUrl,
      options.text,
      options.confirmedAt,
      options.confirmedAt,
      options.confirmedAt
    );
  insertClaims(
    database,
    options.id,
    { medications: [], instructions: [], labResults: [] },
    [
      {
        id: `${options.id}-observation-1`,
        category: options.category,
        textAsWritten: options.text,
        valueAsWritten:
          options.category === 'nutrition_weight' ? '3.2' : null,
        unitAsWritten:
          options.category === 'nutrition_weight' ? 'kg' : null,
        observedDateAsWritten: options.dateAsWritten,
        confidence: 'high',
        sourcePage: null,
        sourceBlockIds: [],
      },
    ]
  );
}

function medicationEvidence(
  documentId: string,
  claimId: string,
  discipline: Discipline,
  originalWording: string,
  blockId: string
) {
  return {
    documentId,
    claimId,
    discipline,
    originalWording,
    sourcePage: 0,
    sourceBlockIds: [blockId],
  };
}

function seedReconciliationRuns(database: DatabaseSync): void {
  const insertRun = database.prepare(
    `INSERT INTO reconciliation_runs (
      id, resident_id, input_document_ids_json, model, evaluation_date, created_at
    ) VALUES (?, ?, ?, 'fixture-reconciliation-v1', '2026-07-31', ?)`
  );
  const insertFlag = database.prepare(
    `INSERT INTO reconciliation_flags (
      id, run_id, resident_id, type, review_priority, headline, explanation,
      question_to_ask, document_ids_json, claim_ids_json, evidence_json,
      interaction_rule_id, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
  );

  insertRun.run(
    'demo-run-a',
    'resident-a-medication',
    JSON.stringify([
      'demo-a-apixaban-2-5',
      'demo-a-apixaban-5',
      'demo-a-ibuprofen',
    ]),
    SEEDED_AT
  );
  const apixabanFive = medicationEvidence(
    'demo-a-apixaban-5',
    'demo-a-apixaban-5-med-1',
    'general_practice',
    'Apixaban · 5 mg · oral · twice daily',
    'case-a-apixaban-5'
  );
  const apixabanTwoFive = medicationEvidence(
    'demo-a-apixaban-2-5',
    'demo-a-apixaban-2-5-med-1',
    'pharmacy',
    'Apixaban · 2.5 mg · oral · twice daily',
    'case-a-apixaban-2-5'
  );
  const ibuprofen = medicationEvidence(
    'demo-a-ibuprofen',
    'demo-a-ibuprofen-med-1',
    'general_practice',
    'Ibuprofen · 200 mg · oral · as needed',
    'case-a-ibuprofen'
  );
  insertFlag.run(
    'demo-flag-a-interaction',
    'demo-run-a',
    'resident-a-medication',
    'possible_interaction',
    'high',
    'Possible interaction to confirm',
    `${APIXABAN_IBUPROFEN_RULE.explanation} This app cannot determine what is appropriate for an individual person.`,
    'Can a doctor or pharmacist confirm whether these medicines may interact?',
    JSON.stringify([
      'demo-a-apixaban-2-5',
      'demo-a-apixaban-5',
      'demo-a-ibuprofen',
    ]),
    JSON.stringify([
      'demo-a-apixaban-2-5-med-1',
      'demo-a-apixaban-5-med-1',
      'demo-a-ibuprofen-med-1',
    ]),
    JSON.stringify([apixabanTwoFive, apixabanFive, ibuprofen]),
    APIXABAN_IBUPROFEN_RULE.id,
    SEEDED_AT,
    SEEDED_AT
  );
  insertFlag.run(
    'demo-flag-a-dose',
    'demo-run-a',
    'resident-a-medication',
    'different_dose',
    'high',
    'Different recorded doses',
    'Two confirmed records list different doses for Apixaban. The records do not show which entry is current.',
    'Can the care team confirm which recorded dose is current?',
    JSON.stringify(['demo-a-apixaban-2-5', 'demo-a-apixaban-5']),
    JSON.stringify([
      'demo-a-apixaban-2-5-med-1',
      'demo-a-apixaban-5-med-1',
    ]),
    JSON.stringify([apixabanTwoFive, apixabanFive]),
    null,
    SEEDED_AT,
    SEEDED_AT
  );

  insertRun.run(
    'demo-run-b',
    'resident-b-translation',
    JSON.stringify(['demo-b-discharge', 'demo-b-pharmacy']),
    SEEDED_AT
  );
  insertRun.run(
    'demo-run-c',
    'resident-c-follow-up',
    JSON.stringify(['demo-c-rn-activity', 'demo-c-weight-loss']),
    SEEDED_AT
  );
  insertFlag.run(
    'demo-flag-c-follow-up',
    'demo-run-c',
    'resident-c-follow-up',
    'weight_loss_without_follow_up',
    'medium',
    'Weight loss without a later RN or GP follow-up',
    'A dietitian record notes weight loss. A later confirmed RN or GP follow-up about weight or nutrition was not found.',
    'Can the RN or GP confirm whether this weight change has been reviewed?',
    JSON.stringify(['demo-c-weight-loss']),
    JSON.stringify(['demo-c-weight-loss-observation-1']),
    JSON.stringify([
      {
        documentId: 'demo-c-weight-loss',
        claimId: 'demo-c-weight-loss-observation-1',
        discipline: 'dietetics',
        originalWording:
          'Unplanned weight loss of 3.2 kg since the last care conference.',
        sourcePage: null,
        sourceBlockIds: [],
      },
    ]),
    null,
    SEEDED_AT,
    SEEDED_AT
  );
}

function seedUncertainDraft(
  database: DatabaseSync,
  storagePath: string
): void {
  const draftId = 'demo-d-uncertain-medication';
  const filename = 'uncertain-metoprolol-label.jpg';
  const buffer = fs.readFileSync(fixturePath(filename));
  const extraction = findFixtureDocument(buffer, draftId);
  if (!extraction) {
    throw new Error(`Fixture extraction was not found for ${filename}.`);
  }
  const sourceFileUrl = copyFixtureSource(
    storagePath,
    `drafts/${draftId}`,
    filename
  );
  database
    .prepare(
      `INSERT INTO document_drafts (
        id, resident_id, created_by_actor_id, discipline, capture_kind,
        capture_context, media_duration_seconds, transcript_segments_json,
        processing_status, document_type, provider_as_written,
        specialty_as_written, document_date_as_written, original_filename,
        mime_type, source_file_url, raw_text, extraction_confidence,
        uncertain_spans_json, provenance_json, proposed_claims_json,
        proposed_observations_json, processing_error, expires_at, created_at,
        updated_at
      ) VALUES (?, 'resident-d-uncertainty', 'specialist-rn-demo',
        'registered_nurse', 'photo', 'medication_chart', NULL, '[]', 'ready',
        'prescription_label', 'Demo Pharmacy', 'Pharmacy', '30 July 2026', ?,
        'image/jpeg', ?, ?, ?, ?, ?, ?, '[]', NULL, '2026-08-01T12:00:00.000Z',
        '2026-07-30T12:00:00.000Z', '2026-07-30T12:00:00.000Z')`
    )
    .run(
      draftId,
      filename,
      sourceFileUrl,
      extraction.rawText,
      extraction.extractionConfidence,
      JSON.stringify(extraction.uncertainSpans),
      JSON.stringify(extraction.provenance),
      JSON.stringify(extraction.claims)
    );
}

function seedConferenceHistory(database: DatabaseSync): void {
  const conferenceId = 'demo-conference-c-previous';
  const decision =
    'Weight-loss follow-up was discussed with the care team.';
  const action = 'Review the weight chart with the GP.';
  database
    .prepare(
      `INSERT INTO conferences (
        id, resident_id, source_briefing_pack_id, started_by_actor_id,
        confirmed_by_actor_id, status, note_kind, raw_notes, corrected_notes,
        original_filename, mime_type, source_file_url, media_duration_seconds,
        transcript_segments_json, uncertain_spans_json,
        proposed_decisions_json, proposed_action_items_json, started_at,
        processed_at, confirmed_at, updated_at
      ) VALUES (?, 'resident-c-follow-up', NULL,
        'specialist-coordinator-demo', 'specialist-coordinator-demo',
        'confirmed', 'typed', ?, ?, NULL, NULL, NULL, NULL, '[]', '[]', ?, ?,
        '2026-07-25T09:00:00.000Z', '2026-07-25T09:05:00.000Z',
        '2026-07-25T09:10:00.000Z', '2026-07-25T09:10:00.000Z')`
    )
    .run(
      conferenceId,
      `Decision: ${decision}\nAction: ${action}`,
      `Decision: ${decision}\nAction: ${action}`,
      JSON.stringify([
        {
          id: 'demo-conference-c-decision-proposal',
          decisionAsWritten: decision,
          sourceDiscussionItemId: 'demo-flag-c-follow-up',
          sourceDiscussionItemLabelAsWritten:
            'Weight loss without a later RN or GP follow-up',
        },
      ]),
      JSON.stringify([
        {
          id: 'demo-conference-c-action-proposal',
          actionAsWritten: action,
          responsibleDiscipline: 'dietetics',
          responsiblePersonAsWritten: 'Mei Wong',
          dueDateAsWritten: '4 August 2026',
          dueDateIso: '2026-08-04',
          sourceDiscussionItemId: 'demo-flag-c-follow-up',
          sourceDiscussionItemLabelAsWritten:
            'Weight loss without a later RN or GP follow-up',
        },
      ])
    );
  database
    .prepare(
      `INSERT INTO conference_decisions (
        id, conference_id, resident_id, decision_as_written,
        source_discussion_item_id, source_discussion_item_label_as_written,
        confirmed_by_actor_id, confirmed_at
      ) VALUES ('demo-conference-c-decision', ?, 'resident-c-follow-up', ?, ?,
        'Weight loss without a later RN or GP follow-up',
        'specialist-coordinator-demo', '2026-07-25T09:10:00.000Z')`
    )
    .run(conferenceId, decision, 'demo-flag-c-follow-up');
  database
    .prepare(
      `INSERT INTO action_items (
        id, conference_id, resident_id, action_as_written,
        responsible_discipline, responsible_person_as_written,
        due_date_as_written, due_date_iso, source_discussion_item_id,
        source_discussion_item_label_as_written, status,
        confirmed_by_actor_id, confirmed_at, updated_at
      ) VALUES ('demo-action-c-review-weight', ?, 'resident-c-follow-up', ?,
        'dietetics', 'Mei Wong', '4 August 2026', '2026-08-04', ?,
        'Weight loss without a later RN or GP follow-up', 'open',
        'specialist-coordinator-demo', '2026-07-25T09:10:00.000Z',
        '2026-07-25T09:10:00.000Z')`
    )
    .run(conferenceId, action, 'demo-flag-c-follow-up');
  database
    .prepare(
      `INSERT INTO action_item_events (
        id, action_item_id, actor_id, from_status, to_status, created_at
      ) VALUES ('demo-action-c-open-event', 'demo-action-c-review-weight',
        'specialist-coordinator-demo', NULL, 'open',
        '2026-07-25T09:10:00.000Z')`
    )
    .run();
}

function seedActivity(database: DatabaseSync): void {
  const insert = database.prepare(
    `INSERT INTO activity_log (
      id, resident_id, actor_id, action, target_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?)`
  );
  for (const seed of DOCUMENT_SEEDS) {
    insert.run(
      `demo-activity-${seed.id}`,
      seed.residentId,
      seed.actorId,
      'capture_confirmed',
      seed.id,
      seed.confirmedAt
    );
  }
  for (const [id, actorId, targetId, timestamp] of [
    [
      'demo-activity-c-weight',
      'specialist-dietitian-demo',
      'demo-c-weight-loss',
      '2026-07-01T08:30:00.000Z',
    ],
    [
      'demo-activity-c-rn',
      'specialist-rn-demo',
      'demo-c-rn-activity',
      '2026-07-20T08:30:00.000Z',
    ],
  ] as const) {
    insert.run(
      id,
      'resident-c-follow-up',
      actorId,
      'capture_confirmed',
      targetId,
      timestamp
    );
  }
  insert.run(
    'demo-activity-a-reconciliation',
    'resident-a-medication',
    'specialist-coordinator-demo',
    'reconciliation_completed',
    'demo-run-a',
    SEEDED_AT
  );
  insert.run(
    'demo-activity-c-reconciliation',
    'resident-c-follow-up',
    'specialist-coordinator-demo',
    'reconciliation_completed',
    'demo-run-c',
    SEEDED_AT
  );
  insert.run(
    'demo-activity-c-conference',
    'resident-c-follow-up',
    'specialist-coordinator-demo',
    'conference_outcomes_confirmed',
    'demo-conference-c-previous',
    '2026-07-25T09:10:00.000Z'
  );
}

export function seedFixtureScenarioData(
  database: DatabaseSync,
  storagePath: string
): void {
  const resolvedStoragePath = path.resolve(storagePath);
  const blockedPaths = new Set([
    path.parse(resolvedStoragePath).root,
    os.homedir(),
    process.cwd(),
    path.resolve(__dirname, '../..'),
    path.resolve(__dirname, '../../..'),
  ]);
  if (blockedPaths.has(resolvedStoragePath)) {
    throw new Error(
      `Refusing to reset unsafe demo storage path: ${resolvedStoragePath}`
    );
  }

  fs.rmSync(resolvedStoragePath, { recursive: true, force: true });
  fs.mkdirSync(resolvedStoragePath, { recursive: true });
  database.exec('BEGIN IMMEDIATE');
  try {
    for (const seed of DOCUMENT_SEEDS) {
      const buffer = fs.readFileSync(fixturePath(seed.filename));
      const extraction = findFixtureDocument(buffer, seed.id);
      if (!extraction) {
        throw new Error(
          `Fixture extraction was not found for ${seed.filename}.`
        );
      }
      insertDocument(database, resolvedStoragePath, seed, extraction);
    }

    insertTypedObservation(database, resolvedStoragePath, {
      id: 'demo-c-weight-loss',
      actorId: 'specialist-dietitian-demo',
      discipline: 'dietetics',
      text: 'Unplanned weight loss of 3.2 kg since the last care conference.',
      category: 'nutrition_weight',
      dateAsWritten: '1 July 2026',
      confirmedAt: '2026-07-01T08:30:00.000Z',
    });
    insertTypedObservation(database, resolvedStoragePath, {
      id: 'demo-c-rn-activity',
      actorId: 'specialist-rn-demo',
      discipline: 'registered_nurse',
      text: 'Resident joined the morning activity group.',
      category: 'symptoms_general',
      dateAsWritten: '20 July 2026',
      confirmedAt: '2026-07-20T08:30:00.000Z',
    });

    seedReconciliationRuns(database);
    seedUncertainDraft(database, resolvedStoragePath);
    seedConferenceHistory(database);
    seedActivity(database);

    database
      .prepare(
        `UPDATE residents
         SET updated_at = CASE id
           WHEN 'resident-a-medication' THEN '2026-07-31T00:00:00.000Z'
           WHEN 'resident-b-translation' THEN '2026-06-20T09:00:00.000Z'
           WHEN 'resident-c-follow-up' THEN '2026-07-25T09:10:00.000Z'
           WHEN 'resident-d-uncertainty' THEN '2026-07-30T12:00:00.000Z'
           ELSE updated_at
         END`
      )
      .run();
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    fs.rmSync(resolvedStoragePath, { recursive: true, force: true });
    throw error;
  }
}
