import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';

import { DisciplineSchema, ResidentSchema } from '../contracts';
import { requireDemoActor, requireResidentAccess } from '../http/demoAccess';
import { sendApiError } from '../http/errors';
import { getConfirmedDocuments } from './documents';
import { buildResidentCaseFile } from '../services/caseFile';

interface ResidentRow {
  id: string;
  demo_key: string;
  display_name: string;
  description: string;
  preferred_language: 'en' | 'zh-CN';
  room_label: string;
  next_conference_at: string | null;
  relationship_label: string;
  created_at: string;
  updated_at: string;
  document_count: number;
  medication_count: number;
  open_flag_count: number;
}

const RESIDENT_SELECT = `
  SELECT
    r.id,
    r.demo_key,
    r.display_name,
    r.description,
    r.preferred_language,
    r.room_label,
    r.next_conference_at,
    ra.relationship_label,
    r.created_at,
    r.updated_at,
    (
      SELECT COUNT(*)
      FROM documents d
      WHERE d.resident_id = r.id
    ) AS document_count,
    (
      SELECT COUNT(*)
      FROM medication_claims mc
      JOIN documents d ON d.id = mc.document_id
      WHERE d.resident_id = r.id
    ) AS medication_count,
    (
      SELECT COUNT(*)
      FROM reconciliation_flags rf
      WHERE rf.resident_id = r.id
        AND rf.status = 'open'
        AND rf.run_id = (
          SELECT rr.id
          FROM reconciliation_runs rr
          WHERE rr.resident_id = r.id
          ORDER BY rr.created_at DESC, rr.rowid DESC
          LIMIT 1
        )
    ) AS open_flag_count
  FROM residents r
  JOIN resident_assignments ra ON ra.resident_id = r.id
`;

function mapResident(row: ResidentRow) {
  return ResidentSchema.parse({
    id: row.id,
    demoKey: row.demo_key,
    displayName: row.display_name,
    description: row.description,
    preferredLanguage: row.preferred_language,
    roomLabel: row.room_label,
    nextConferenceAt: row.next_conference_at,
    relationshipLabel: row.relationship_label,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    documentCount: row.document_count,
    medicationCount: row.medication_count,
    openFlagCount: row.open_flag_count,
  });
}

export function createResidentsRouter(database: DatabaseSync): Router {
  const router = Router();

  router.get('/', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const rows = database
      .prepare(`${RESIDENT_SELECT} WHERE ra.actor_id = ? ORDER BY r.display_name`)
      .all(actor.id) as unknown as ResidentRow[];
    response.json({ residents: rows.map(mapResident) });
  });

  router.get('/:residentId', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    if (!requireResidentAccess(database, actor.id, request.params.residentId, response)) return;

    const row = database
      .prepare(`${RESIDENT_SELECT} WHERE ra.actor_id = ? AND r.id = ?`)
      .get(actor.id, request.params.residentId) as unknown as ResidentRow | undefined;
    if (!row) {
      return sendApiError(response, {
        status: 404,
        code: 'RESIDENT_NOT_FOUND',
        message: 'Resident not found.',
      });
    }
    response.json({ resident: mapResident(row) });
  });

  router.get('/:residentId/activity', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    if (!requireResidentAccess(database, actor.id, request.params.residentId, response)) return;
    const activity = database
      .prepare(
        `SELECT
           al.id,
           al.resident_id AS residentId,
           al.actor_id AS actorId,
           da.display_name AS actorDisplayName,
           al.action,
           al.target_id AS targetId,
           al.created_at AS createdAt
         FROM activity_log al
         LEFT JOIN demo_actors da ON da.id = al.actor_id
         WHERE al.resident_id = ?
         ORDER BY al.created_at DESC
         LIMIT 100`
      )
      .all(request.params.residentId);
    response.json({ activity });
  });

  router.get('/:residentId/case-file', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    if (!requireResidentAccess(database, actor.id, request.params.residentId, response)) return;
    const parsedDiscipline = DisciplineSchema.optional().safeParse(request.query.discipline);
    if (!parsedDiscipline.success) {
      return sendApiError(response, {
        status: 400,
        code: 'INVALID_DISCIPLINE_FILTER',
        message: 'Choose a supported care discipline.',
      });
    }
    response.json({
      caseFile: buildResidentCaseFile(
        database,
        request.params.residentId,
        parsedDiscipline.data
      ),
    });
  });

  router.get('/:residentId/documents', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    if (!requireResidentAccess(database, actor.id, request.params.residentId, response)) return;
    response.json({ documents: getConfirmedDocuments(database, request.params.residentId) });
  });

  return router;
}
