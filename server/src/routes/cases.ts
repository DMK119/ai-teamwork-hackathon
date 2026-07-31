import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';

import { CaseSchema } from '../contracts';
import { sendApiError } from '../http/errors';
import { getConfirmedDocuments } from './documents';

interface CaseRow {
  id: string;
  demo_key: string;
  display_name: string;
  description: string;
  preferred_language: 'en' | 'zh-CN';
  created_at: string;
  updated_at: string;
  document_count: number;
  medication_count: number;
  open_flag_count: number;
}

const CASE_SELECT = `
  SELECT
    c.id,
    c.demo_key,
    c.display_name,
    c.description,
    c.preferred_language,
    c.created_at,
    c.updated_at,
    (
      SELECT COUNT(*)
      FROM documents d
      WHERE d.case_id = c.id
    ) AS document_count,
    (
      SELECT COUNT(*)
      FROM medication_claims mc
      JOIN documents d ON d.id = mc.document_id
      WHERE d.case_id = c.id
    ) AS medication_count,
    (
      SELECT COUNT(*)
      FROM reconciliation_flags rf
      WHERE rf.case_id = c.id AND rf.status = 'open'
    ) AS open_flag_count
  FROM care_cases c
`;

function mapCase(row: CaseRow) {
  return CaseSchema.parse({
    id: row.id,
    demoKey: row.demo_key,
    displayName: row.display_name,
    description: row.description,
    preferredLanguage: row.preferred_language,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    documentCount: row.document_count,
    medicationCount: row.medication_count,
    openFlagCount: row.open_flag_count,
  });
}

export function createCasesRouter(database: DatabaseSync): Router {
  const router = Router();

  router.get('/', (_request, response) => {
    const rows = database
      .prepare(`${CASE_SELECT} ORDER BY c.id`)
      .all() as unknown as CaseRow[];
    response.json({ cases: rows.map(mapCase) });
  });

  router.get('/:caseId', (request, response) => {
    const row = database
      .prepare(`${CASE_SELECT} WHERE c.id = ?`)
      .get(request.params.caseId) as unknown as CaseRow | undefined;

    if (!row) {
      return sendApiError(response, {
        status: 404,
        code: 'CASE_NOT_FOUND',
        message: 'Care case not found.',
      });
    }

    response.json({ case: mapCase(row) });
  });

  router.get('/:caseId/activity', (request, response) => {
    const careCase = database.prepare('SELECT id FROM care_cases WHERE id = ?').get(request.params.caseId);
    if (!careCase) {
      return sendApiError(response, {
        status: 404,
        code: 'CASE_NOT_FOUND',
        message: 'Care case not found.',
      });
    }

    const activity = database
      .prepare(
        `SELECT id, case_id, actor_type, action, target_id, created_at
         FROM activity_log
         WHERE case_id = ?
         ORDER BY created_at DESC
         LIMIT 100`
      )
      .all(request.params.caseId);
    response.json({ activity });
  });

  router.get('/:caseId/documents', (request, response) => {
    const careCase = database.prepare('SELECT id FROM care_cases WHERE id = ?').get(request.params.caseId);
    if (!careCase) {
      return sendApiError(response, {
        status: 404,
        code: 'CASE_NOT_FOUND',
        message: 'Care case not found.',
      });
    }
    response.json({ documents: getConfirmedDocuments(database, request.params.caseId) });
  });

  return router;
}
