import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';
import { v4 as uuid } from 'uuid';

import type { AppConfig } from '../config';
import {
  InteractionRuleSchema,
  ReconciliationEvidenceSchema,
  ReconciliationFlagSchema,
  ReconciliationRunSchema,
  ResidentSummarySchema,
  UpdateReconciliationFlagSchema,
  type InteractionRule,
  type ReconciliationFlag,
  type ResidentSummary,
} from '../contracts';
import { requireDemoActor, requireResidentAccess } from '../http/demoAccess';
import { sendApiError } from '../http/errors';
import {
  buildChecklistItems,
  buildDocumentedMedications,
  reconcileDocuments,
  ReconciliationGenerationError,
  type ReconciliationExplanationGenerator,
} from '../services/reconciliation';
import { getConfirmedDocuments } from './documents';

interface InteractionRuleRow {
  id: string;
  medicine_a: string;
  medicine_b: string;
  explanation: string;
  source_title: string;
  source_url: string;
  source_version: string;
  reviewed_at: string;
}

interface ReconciliationRunRow {
  id: string;
  resident_id: string;
  input_document_ids_json: string;
  model: string;
  evaluation_date: string;
  created_at: string;
}

interface ReconciliationFlagRow {
  id: string;
  run_id: string;
  resident_id: string;
  type: ReconciliationFlag['type'];
  review_priority: ReconciliationFlag['reviewPriority'];
  headline: string;
  explanation: string;
  question_to_ask: string;
  document_ids_json: string;
  claim_ids_json: string;
  evidence_json: string;
  interaction_rule_id: string | null;
  status: ReconciliationFlag['status'];
  created_at: string;
  updated_at: string;
  rule_id: string | null;
  medicine_a: string | null;
  medicine_b: string | null;
  rule_explanation: string | null;
  source_title: string | null;
  source_url: string | null;
  source_version: string | null;
  reviewed_at: string | null;
}

function parseStringArray(value: string): string[] {
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'string')) {
    throw new Error('Stored reconciliation source references are invalid.');
  }
  return parsed;
}

function mapInteractionRule(row: InteractionRuleRow): InteractionRule {
  return InteractionRuleSchema.parse({
    id: row.id,
    medicineA: row.medicine_a,
    medicineB: row.medicine_b,
    explanation: row.explanation,
    sourceTitle: row.source_title,
    sourceUrl: row.source_url,
    sourceVersion: row.source_version,
    reviewedAt: row.reviewed_at,
  });
}

function getInteractionRules(database: DatabaseSync): InteractionRule[] {
  const rows = database
    .prepare(
      `SELECT
        id, medicine_a, medicine_b, explanation, source_title,
        source_url, source_version, reviewed_at
       FROM interaction_rules
       ORDER BY id`
    )
    .all() as unknown as InteractionRuleRow[];
  return rows.map(mapInteractionRule);
}

function mapFlag(row: ReconciliationFlagRow): ReconciliationFlag {
  const interactionRule =
    row.rule_id &&
    row.medicine_a &&
    row.medicine_b &&
    row.rule_explanation &&
    row.source_title &&
    row.source_url &&
    row.source_version &&
    row.reviewed_at
      ? InteractionRuleSchema.parse({
          id: row.rule_id,
          medicineA: row.medicine_a,
          medicineB: row.medicine_b,
          explanation: row.rule_explanation,
          sourceTitle: row.source_title,
          sourceUrl: row.source_url,
          sourceVersion: row.source_version,
          reviewedAt: row.reviewed_at,
        })
      : null;

  return ReconciliationFlagSchema.parse({
    id: row.id,
    runId: row.run_id,
    residentId: row.resident_id,
    type: row.type,
    reviewPriority: row.review_priority,
    headline: row.headline,
    explanation: row.explanation,
    questionToAsk: row.question_to_ask,
    documentIds: parseStringArray(row.document_ids_json),
    claimIds: parseStringArray(row.claim_ids_json),
    evidence: ReconciliationEvidenceSchema.array().parse(JSON.parse(row.evidence_json)),
    interactionRuleId: row.interaction_rule_id,
    interactionRule,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function getRunFlags(database: DatabaseSync, runId: string): ReconciliationFlag[] {
  const rows = database
    .prepare(
      `SELECT
        rf.id, rf.run_id, rf.resident_id, rf.type, rf.review_priority,
        rf.headline, rf.explanation, rf.question_to_ask,
        rf.document_ids_json, rf.claim_ids_json, rf.evidence_json, rf.interaction_rule_id,
        rf.status, rf.created_at, rf.updated_at,
        ir.id AS rule_id, ir.medicine_a, ir.medicine_b,
        ir.explanation AS rule_explanation, ir.source_title,
        ir.source_url, ir.source_version, ir.reviewed_at
       FROM reconciliation_flags rf
       LEFT JOIN interaction_rules ir ON ir.id = rf.interaction_rule_id
       WHERE rf.run_id = ?
       ORDER BY
         CASE rf.review_priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
         rf.type,
         rf.id`
    )
    .all(runId) as unknown as ReconciliationFlagRow[];
  return rows.map(mapFlag);
}

function getLatestRun(database: DatabaseSync, residentId: string): ReconciliationRunRow | null {
  return (
    (database
      .prepare(
        `SELECT
          id, resident_id, input_document_ids_json, model, evaluation_date, created_at
         FROM reconciliation_runs
         WHERE resident_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT 1`
      )
      .get(residentId) as unknown as ReconciliationRunRow | undefined) ?? null
  );
}

function hasUnresolvedUncertainDraft(database: DatabaseSync, residentId: string): boolean {
  const rows = database
    .prepare(
      `SELECT uncertain_spans_json
       FROM document_drafts
       WHERE resident_id = ? AND processing_status = 'ready'`
    )
    .all(residentId) as Array<{ uncertain_spans_json: string }>;
  return rows.some((row) => {
    const spans: unknown = JSON.parse(row.uncertain_spans_json);
    return (
      Array.isArray(spans) &&
      spans.some(
        (span) =>
          typeof span === 'object' &&
          span !== null &&
          'resolved' in span &&
          span.resolved === false
      )
    );
  });
}

export function buildResidentSummary(
  database: DatabaseSync,
  residentId: string
): ResidentSummary {
  const documents = getConfirmedDocuments(database, residentId);
  const latestRun = getLatestRun(database, residentId);
  const flags = latestRun ? getRunFlags(database, latestRun.id) : [];
  const currentDocumentIds = documents.map((document) => document.id).sort();
  const inputDocumentIds = latestRun
    ? parseStringArray(latestRun.input_document_ids_json).sort()
    : [];
  const isStale =
    latestRun !== null &&
    (inputDocumentIds.length !== currentDocumentIds.length ||
      inputDocumentIds.some((id, index) => id !== currentDocumentIds[index]));

  return ResidentSummarySchema.parse({
    residentId,
    reconciliationStatus: latestRun ? (isStale ? 'stale' : 'complete') : 'not_run',
    latestRunId: latestRun?.id ?? null,
    evaluationDate: latestRun?.evaluation_date ?? null,
    inputDocumentIds,
    documentedMedications: buildDocumentedMedications(documents),
    checklistItems: buildChecklistItems(documents, flags),
    flags,
  });
}

export function createReconciliationRouter(
  database: DatabaseSync,
  config: AppConfig,
  now: () => Date,
  explanationGenerator?: ReconciliationExplanationGenerator
): Router {
  const router = Router();

  router.post('/:residentId/reconcile', async (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const { residentId } = request.params;
    if (!requireResidentAccess(database, actor.id, residentId, response)) return;
    if (hasUnresolvedUncertainDraft(database, residentId)) {
      return sendApiError(response, {
        status: 409,
        code: 'UNCERTAIN_SOURCE_UNRESOLVED',
        message: 'Correct and confirm every uncertain source field before reconciling this resident record.',
      });
    }

    const documents = getConfirmedDocuments(database, residentId);
    if (documents.length === 0) {
      return sendApiError(response, {
        status: 422,
        code: 'NO_CONFIRMED_DOCUMENTS',
        message: 'Confirm at least one source document before reconciling this resident record.',
      });
    }

    const evaluationTime = now();
    let result;
    try {
      result = await reconcileDocuments({
        config,
        documents,
        interactionRules: getInteractionRules(database),
        evaluationDate: evaluationTime,
        generator: explanationGenerator,
      });
    } catch (error) {
      if (!(error instanceof ReconciliationGenerationError)) {
        console.error(
          '[resident-reconciliation] explanation failed',
          error instanceof Error ? error.name : 'unknown error'
        );
      }
      return sendApiError(response, {
        status: 503,
        code: 'RECONCILIATION_FAILED',
        message: 'The record comparison could not be completed safely. It is safe to retry.',
        retryable: true,
      });
    }

    const runId = uuid();
    const timestamp = evaluationTime.toISOString();
    const evaluationDate = timestamp.slice(0, 10);
    const explanationByCandidate = new Map(
      result.explanations.map((item) => [item.candidateId, item])
    );
    try {
      database.exec('BEGIN IMMEDIATE');
      database
        .prepare(
          `INSERT INTO reconciliation_runs (
            id, resident_id, input_document_ids_json, model, evaluation_date, created_at
          ) VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          runId,
          residentId,
          JSON.stringify(documents.map((document) => document.id).sort()),
          result.model,
          evaluationDate,
          timestamp
        );
      const insertFlag = database.prepare(
        `INSERT INTO reconciliation_flags (
          id, run_id, resident_id, type, review_priority, headline, explanation,
          question_to_ask, document_ids_json, claim_ids_json, evidence_json,
          interaction_rule_id, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
      );
      for (const candidate of result.candidates) {
        const explanation = explanationByCandidate.get(candidate.id);
        if (!explanation) {
          throw new Error(`Missing validated explanation for ${candidate.id}.`);
        }
        insertFlag.run(
          uuid(),
          runId,
          residentId,
          candidate.type,
          candidate.reviewPriority,
          candidate.headline,
          explanation.explanation,
          explanation.questionToAsk,
          JSON.stringify(candidate.documentIds),
          JSON.stringify(candidate.claimIds),
          JSON.stringify(candidate.evidence),
          candidate.interactionRuleId,
          timestamp,
          timestamp
        );
      }
      database
        .prepare(
          `INSERT INTO activity_log (id, resident_id, actor_id, action, target_id, created_at)
           VALUES (?, ?, ?, 'reconciliation_completed', ?, ?)`
        )
        .run(uuid(), residentId, actor.id, runId, timestamp);
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      console.error(
        '[resident-reconciliation] persistence failed',
        error instanceof Error ? error.name : 'unknown error'
      );
      return sendApiError(response, {
        status: 500,
        code: 'RECONCILIATION_SAVE_FAILED',
        message: 'The comparison was not saved. No partial result was kept.',
        retryable: true,
      });
    }

    const flags = getRunFlags(database, runId);
    return response.status(201).json({
      reconciliation: ReconciliationRunSchema.parse({
        id: runId,
        residentId,
        inputDocumentIds: documents.map((document) => document.id).sort(),
        model: result.model,
        evaluationDate,
        createdAt: timestamp,
        flags,
      }),
    });
  });

  router.get('/:residentId/summary', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const { residentId } = request.params;
    if (!requireResidentAccess(database, actor.id, residentId, response)) return;
    return response.json({ summary: buildResidentSummary(database, residentId) });
  });

  return router;
}

export function createReconciliationFlagsRouter(
  database: DatabaseSync,
  now: () => Date
): Router {
  const router = Router();

  router.patch('/:flagId', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const existing = database
      .prepare('SELECT resident_id FROM reconciliation_flags WHERE id = ?')
      .get(request.params.flagId) as { resident_id: string } | undefined;
    if (!existing) {
      return sendApiError(response, {
        status: 404,
        code: 'RECONCILIATION_FLAG_NOT_FOUND',
        message: 'Reconciliation signal not found.',
      });
    }
    if (!requireResidentAccess(database, actor.id, existing.resident_id, response)) return;
    const parsed = UpdateReconciliationFlagSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(response, {
        status: 400,
        code: 'INVALID_RECONCILIATION_FLAG_STATUS',
        message: 'Choose open, reviewed, or dismissed.',
      });
    }
    const timestamp = now().toISOString();
    database.exec('BEGIN IMMEDIATE');
    try {
      database
        .prepare('UPDATE reconciliation_flags SET status = ?, updated_at = ? WHERE id = ?')
        .run(parsed.data.status, timestamp, request.params.flagId);
      database
        .prepare(
          `INSERT INTO activity_log (id, resident_id, actor_id, action, target_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          uuid(),
          existing.resident_id,
          actor.id,
          `reconciliation_flag_${parsed.data.status}`,
          request.params.flagId,
          timestamp
        );
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
    return response.json({
      flag: {
        id: request.params.flagId,
        status: parsed.data.status,
        updatedAt: timestamp,
      },
    });
  });

  return router;
}
