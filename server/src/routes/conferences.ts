import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import { Router, type Response } from 'express';
import multer from 'multer';
import { v4 as uuid } from 'uuid';
import { z } from 'zod';

import type { AppConfig } from '../config';
import {
  ActionItemHistorySchema,
  ActionItemSchema,
  ConferenceActionProposalSchema,
  ConferenceDecisionProposalSchema,
  ConferenceDecisionSchema,
  ConferenceProcessFieldsSchema,
  ConferenceSchema,
  ConfirmConferenceRequestSchema,
  StartConferenceRequestSchema,
  TranscriptSegmentSchema,
  UncertainSpanSchema,
  UpdateActionItemSchema,
  type ActionItem,
  type ActionItemHistory,
  type Conference,
  type ConferenceActionProposal,
  type ConferenceDecisionProposal,
  type ConferenceDecision,
  type DemoActor,
} from '../contracts';
import { requireDemoActor, requireResidentAccess } from '../http/demoAccess';
import { sendApiError } from '../http/errors';
import {
  MAX_AUDIO_BYTES,
  MAX_AUDIO_SECONDS,
  UploadValidationError,
  validateUpload,
} from '../lib/uploadValidation';
import {
  ConferenceProcessingError,
  processConferenceNotes,
} from '../services/conferenceProcessor';

interface ConferenceRow {
  id: string;
  resident_id: string;
  source_briefing_pack_id: string | null;
  started_by_actor_id: string;
  confirmed_by_actor_id: string | null;
  status: Conference['status'];
  note_kind: Conference['noteKind'];
  raw_notes: string;
  corrected_notes: string | null;
  original_filename: string | null;
  mime_type: string | null;
  source_file_url: string | null;
  media_duration_seconds: number | null;
  transcript_segments_json: string;
  uncertain_spans_json: string;
  proposed_decisions_json: string;
  proposed_action_items_json: string;
  started_at: string;
  processed_at: string | null;
  confirmed_at: string | null;
  updated_at: string;
}

interface DecisionRow {
  id: string;
  conference_id: string;
  resident_id: string;
  decision_as_written: string;
  source_discussion_item_id: string | null;
  source_discussion_item_label_as_written: string | null;
  confirmed_by_actor_id: string;
  confirmed_at: string;
}

interface ActionRow {
  id: string;
  conference_id: string;
  resident_id: string;
  action_as_written: string;
  responsible_discipline: ActionItem['responsibleDiscipline'];
  responsible_person_as_written: string | null;
  due_date_as_written: string | null;
  due_date_iso: string | null;
  source_discussion_item_id: string | null;
  source_discussion_item_label_as_written: string | null;
  status: ActionItem['status'];
  confirmed_by_actor_id: string;
  confirmed_at: string;
  updated_at: string;
}

interface ActionHistoryRow {
  id: string;
  action_item_id: string;
  actor_id: string;
  actor_display_name: string;
  from_status: ActionItem['status'] | null;
  to_status: ActionItem['status'];
  created_at: string;
}

const CONFERENCE_SELECT = `
  SELECT
    id, resident_id, source_briefing_pack_id, started_by_actor_id,
    confirmed_by_actor_id, status, note_kind, raw_notes, corrected_notes,
    original_filename, mime_type, source_file_url, media_duration_seconds,
    transcript_segments_json, uncertain_spans_json, proposed_decisions_json,
    proposed_action_items_json, started_at, processed_at, confirmed_at, updated_at
  FROM conferences
`;

function parseJson<T>(json: string, schema: z.ZodType<T>): T {
  return schema.parse(JSON.parse(json));
}

function requireCoordinator(actor: DemoActor, response: Response): boolean {
  if (actor.mode === 'specialist' && actor.discipline === 'coordinator') {
    return true;
  }
  sendApiError(response, {
    status: 403,
    code: 'COORDINATOR_REQUIRED',
    message: 'Only the selected care-conference coordinator can save conference outcomes.',
  });
  return false;
}

function isCoordinator(actor: DemoActor): boolean {
  return actor.mode === 'specialist' && actor.discipline === 'coordinator';
}

function loadActionHistory(
  database: DatabaseSync,
  actionItemId: string
): ActionItemHistory[] {
  const rows = database
    .prepare(
      `SELECT
         aie.id,
         aie.action_item_id,
         aie.actor_id,
         da.display_name AS actor_display_name,
         aie.from_status,
         aie.to_status,
         aie.created_at
       FROM action_item_events aie
       JOIN demo_actors da ON da.id = aie.actor_id
       WHERE aie.action_item_id = ?
       ORDER BY aie.created_at, aie.rowid`
    )
    .all(actionItemId) as unknown as ActionHistoryRow[];
  return rows.map((row) =>
    ActionItemHistorySchema.parse({
      id: row.id,
      actionItemId: row.action_item_id,
      actorId: row.actor_id,
      actorDisplayName: row.actor_display_name,
      fromStatus: row.from_status,
      toStatus: row.to_status,
      createdAt: row.created_at,
    })
  );
}

function mapAction(database: DatabaseSync, row: ActionRow): ActionItem {
  return ActionItemSchema.parse({
    id: row.id,
    conferenceId: row.conference_id,
    residentId: row.resident_id,
    actionAsWritten: row.action_as_written,
    responsibleDiscipline: row.responsible_discipline,
    responsiblePersonAsWritten: row.responsible_person_as_written,
    dueDateAsWritten: row.due_date_as_written,
    dueDateIso: row.due_date_iso,
    sourceDiscussionItemId: row.source_discussion_item_id,
    sourceDiscussionItemLabelAsWritten:
      row.source_discussion_item_label_as_written,
    status: row.status,
    confirmedByActorId: row.confirmed_by_actor_id,
    confirmedAt: row.confirmed_at,
    updatedAt: row.updated_at,
    history: loadActionHistory(database, row.id),
  });
}

function loadActions(database: DatabaseSync, conferenceId: string): ActionItem[] {
  const rows = database
    .prepare(
      `SELECT
         id, conference_id, resident_id, action_as_written,
         responsible_discipline, responsible_person_as_written,
         due_date_as_written, due_date_iso, source_discussion_item_id,
         source_discussion_item_label_as_written, status,
         confirmed_by_actor_id, confirmed_at, updated_at
       FROM action_items
       WHERE conference_id = ?
       ORDER BY confirmed_at, rowid`
    )
    .all(conferenceId) as unknown as ActionRow[];
  return rows.map((row) => mapAction(database, row));
}

function loadDecisions(
  database: DatabaseSync,
  conferenceId: string
): ConferenceDecision[] {
  const rows = database
    .prepare(
      `SELECT
         id, conference_id, resident_id, decision_as_written,
         source_discussion_item_id, source_discussion_item_label_as_written,
         confirmed_by_actor_id, confirmed_at
       FROM conference_decisions
       WHERE conference_id = ?
       ORDER BY confirmed_at, rowid`
    )
    .all(conferenceId) as unknown as DecisionRow[];
  return rows.map((row) =>
    ConferenceDecisionSchema.parse({
      id: row.id,
      conferenceId: row.conference_id,
      residentId: row.resident_id,
      decisionAsWritten: row.decision_as_written,
      sourceDiscussionItemId: row.source_discussion_item_id,
      sourceDiscussionItemLabelAsWritten:
        row.source_discussion_item_label_as_written,
      confirmedByActorId: row.confirmed_by_actor_id,
      confirmedAt: row.confirmed_at,
    })
  );
}

function mapConference(database: DatabaseSync, row: ConferenceRow): Conference {
  return ConferenceSchema.parse({
    id: row.id,
    residentId: row.resident_id,
    briefingPackId: row.source_briefing_pack_id,
    startedByActorId: row.started_by_actor_id,
    confirmedByActorId: row.confirmed_by_actor_id,
    status: row.status,
    noteKind: row.note_kind,
    rawNotes: row.raw_notes,
    correctedNotes: row.corrected_notes,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sourceFileUrl: row.source_file_url,
    mediaDurationSeconds: row.media_duration_seconds,
    transcriptSegments: parseJson(
      row.transcript_segments_json,
      z.array(TranscriptSegmentSchema)
    ),
    uncertainSpans: parseJson(
      row.uncertain_spans_json,
      z.array(UncertainSpanSchema)
    ),
    proposedDecisions: parseJson(
      row.proposed_decisions_json,
      z.array(ConferenceDecisionProposalSchema)
    ),
    proposedActionItems: parseJson(
      row.proposed_action_items_json,
      z.array(ConferenceActionProposalSchema)
    ),
    decisions: loadDecisions(database, row.id),
    actionItems: loadActions(database, row.id),
    startedAt: row.started_at,
    processedAt: row.processed_at,
    confirmedAt: row.confirmed_at,
    updatedAt: row.updated_at,
  });
}

export function getConference(
  database: DatabaseSync,
  conferenceId: string
): Conference | null {
  const row = database
    .prepare(`${CONFERENCE_SELECT} WHERE id = ?`)
    .get(conferenceId) as unknown as ConferenceRow | undefined;
  return row ? mapConference(database, row) : null;
}

export function getResidentConferences(
  database: DatabaseSync,
  residentId: string
): Conference[] {
  const rows = database
    .prepare(
      `${CONFERENCE_SELECT}
       WHERE resident_id = ?
       ORDER BY started_at DESC, rowid DESC`
    )
    .all(residentId) as unknown as ConferenceRow[];
  return rows.map((row) => mapConference(database, row));
}

function sourceDiscussionItems(
  database: DatabaseSync,
  conference: Conference
): Array<{ id: string; label: string }> {
  if (!conference.briefingPackId) return [];
  const row = database
    .prepare('SELECT snapshot_json FROM briefing_packs WHERE id = ?')
    .get(conference.briefingPackId) as { snapshot_json: string } | undefined;
  if (!row) return [];
  const snapshot = z
    .object({
      openSignals: z.array(z.object({ id: z.string(), headline: z.string() }).passthrough()),
    })
    .passthrough()
    .parse(JSON.parse(row.snapshot_json));
  return snapshot.openSignals.map((signal) => ({
    id: signal.id,
    label: signal.headline,
  }));
}

function storageUrl(relativePath: string): string {
  return `/uploads/${relativePath
    .split(path.sep)
    .map(encodeURIComponent)
    .join('/')}`;
}

function validConfirmationWording(
  correctedNotes: string,
  decisions: ConferenceDecisionProposal[],
  actionItems: ConferenceActionProposal[]
): boolean {
  const normalizedNotes = correctedNotes.toLocaleLowerCase();
  const wording = [
    ...decisions.map((decision) => decision.decisionAsWritten),
    ...actionItems.flatMap((action) => [
      action.actionAsWritten,
      action.responsiblePersonAsWritten,
      action.dueDateAsWritten,
    ]),
  ].filter((value): value is string => Boolean(value));
  const disciplineTerms: Record<NonNullable<ConferenceActionProposal['responsibleDiscipline']>, string[]> = {
    registered_nurse: ['registered nurse', 'nursing', 'rn'],
    physiotherapy: ['physiotherapy', 'physio'],
    dietetics: ['dietetics', 'dietitian'],
    general_practice: ['general practice', 'gp'],
    pharmacy: ['pharmacy', 'pharmacist'],
    coordinator: ['coordinator'],
  };
  const wordingIsPresent = wording.every(
    (value) =>
      !value.includes('?') &&
      normalizedNotes.includes(value.toLocaleLowerCase())
  );
  const disciplinesArePresent = actionItems.every(
    (action) =>
      action.responsibleDiscipline === null ||
      disciplineTerms[action.responsibleDiscipline].some((term) =>
        normalizedNotes.includes(term)
      )
  );
  return wordingIsPresent && disciplinesArePresent;
}

function validResolvedUncertainty(
  conference: Conference,
  correctedNotes: string,
  resolutions: Array<{ fieldPath: string; correctedValue: string }>
): boolean {
  return conference.uncertainSpans
    .filter((span) => !span.resolved)
    .every((span) => {
      const resolution = resolutions.find(
        (item) => item.fieldPath === span.fieldPath
      );
      return (
        span.fieldPath === 'rawNotes' &&
        resolution?.correctedValue === correctedNotes &&
        correctedNotes !== span.textAsRead &&
        !correctedNotes.includes('?')
      );
    });
}

export function createResidentConferencesRouter(
  database: DatabaseSync,
  now: () => Date
): Router {
  const router = Router();

  router.get('/:residentId/conferences', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    if (
      !requireResidentAccess(
        database,
        actor.id,
        request.params.residentId,
        response
      )
    ) {
      return;
    }
    const conferences = getResidentConferences(
      database,
      request.params.residentId
    );
    return response.json({
      conferences: isCoordinator(actor)
        ? conferences
        : conferences.filter((conference) => conference.status === 'confirmed'),
    });
  });

  router.post('/:residentId/conferences', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const { residentId } = request.params;
    if (!requireResidentAccess(database, actor.id, residentId, response)) return;
    if (!requireCoordinator(actor, response)) return;
    const body = StartConferenceRequestSchema.safeParse(request.body);
    if (!body.success) {
      return sendApiError(response, {
        status: 400,
        code: 'INVALID_CONFERENCE_REQUEST',
        message: 'Choose a valid saved briefing pack or start without one.',
      });
    }
    const briefingPackId = body.data.briefingPackId ?? null;
    if (briefingPackId) {
      const pack = database
        .prepare(
          'SELECT resident_id FROM briefing_packs WHERE id = ?'
        )
        .get(briefingPackId) as { resident_id: string } | undefined;
      if (!pack || pack.resident_id !== residentId) {
        return sendApiError(response, {
          status: 422,
          code: 'BRIEFING_PACK_RESIDENT_MISMATCH',
          message: 'Choose a briefing pack saved for this resident.',
        });
      }
    }
    const conferenceId = uuid();
    const timestamp = now().toISOString();
    try {
      database.exec('BEGIN IMMEDIATE');
      database
        .prepare(
          `INSERT INTO conferences (
            id, resident_id, source_briefing_pack_id, started_by_actor_id,
            status, started_at, updated_at
          ) VALUES (?, ?, ?, ?, 'draft', ?, ?)`
        )
        .run(
          conferenceId,
          residentId,
          briefingPackId,
          actor.id,
          timestamp,
          timestamp
        );
      database
        .prepare(
          `INSERT INTO activity_log (
            id, resident_id, actor_id, action, target_id, created_at
          ) VALUES (?, ?, ?, 'conference_started', ?, ?)`
        )
        .run(uuid(), residentId, actor.id, conferenceId, timestamp);
      database.exec('COMMIT');
    } catch (error) {
      try {
        database.exec('ROLLBACK');
      } catch {
        // The transaction may have failed before it opened.
      }
      return sendApiError(response, {
        status: 500,
        code: 'CONFERENCE_START_FAILED',
        message: 'The conference workspace was not started. Try again.',
        retryable: true,
      });
    }
    return response.status(201).json({
      conference: getConference(database, conferenceId),
    });
  });

  return router;
}

export function createConferencesRouter(
  database: DatabaseSync,
  config: AppConfig,
  now: () => Date
): Router {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { files: 1, fileSize: MAX_AUDIO_BYTES },
  });

  router.get('/:conferenceId', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const conference = getConference(database, request.params.conferenceId);
    if (!conference) {
      return sendApiError(response, {
        status: 404,
        code: 'CONFERENCE_NOT_FOUND',
        message: 'Care conference not found.',
      });
    }
    if (
      !requireResidentAccess(
        database,
        actor.id,
        conference.residentId,
        response
      )
    ) {
      return;
    }
    if (conference.status !== 'confirmed' && !isCoordinator(actor)) {
      return sendApiError(response, {
        status: 403,
        code: 'CONFERENCE_NOT_CONFIRMED',
        message:
          'Unconfirmed conference proposals are visible only in the coordinator workspace.',
      });
    }
    return response.json({ conference });
  });

  router.post('/:conferenceId/process-notes', (request, response) => {
    upload.single('file')(request, response, (uploadError) => {
      void (async () => {
        if (
          uploadError instanceof multer.MulterError &&
          uploadError.code === 'LIMIT_FILE_SIZE'
        ) {
          return sendApiError(response, {
            status: 413,
            code: 'AUDIO_LIMIT_EXCEEDED',
            message:
              'Conference voice notes must be no longer than 60 seconds and no larger than 10 MB.',
          });
        }
        if (uploadError) {
          return sendApiError(response, {
            status: 400,
            code: 'CONFERENCE_NOTES_INVALID',
            message: 'The conference notes could not be read.',
          });
        }
        const actor = requireDemoActor(database, request, response);
        if (!actor) return;
        const conference = getConference(
          database,
          request.params.conferenceId
        );
        if (!conference) {
          return sendApiError(response, {
            status: 404,
            code: 'CONFERENCE_NOT_FOUND',
            message: 'Care conference not found.',
          });
        }
        if (
          !requireResidentAccess(
            database,
            actor.id,
            conference.residentId,
            response
          )
        ) {
          return;
        }
        if (!requireCoordinator(actor, response)) return;
        if (conference.status !== 'draft') {
          return sendApiError(response, {
            status: 409,
            code: 'CONFERENCE_ALREADY_PROCESSED',
            message:
              'These conference notes have already been processed. Review the proposals before confirmation.',
          });
        }
        const fields = ConferenceProcessFieldsSchema.safeParse({
          noteKind: request.body.noteKind,
          typedNotes:
            typeof request.body.typedNotes === 'string' &&
            request.body.typedNotes.trim()
              ? request.body.typedNotes
              : null,
          mediaDurationSeconds:
            typeof request.body.mediaDurationSeconds === 'string' &&
            request.body.mediaDurationSeconds.trim()
              ? request.body.mediaDurationSeconds
              : null,
        });
        if (!fields.success) {
          return sendApiError(response, {
            status: 400,
            code: 'INVALID_CONFERENCE_NOTES',
            message:
              'Choose typed notes or a voice memo no longer than 60 seconds.',
          });
        }

        let buffer: Buffer | null = null;
        let originalFilename: string | null = null;
        let mimeType: string | null = null;
        let filePath: string | null = null;
        let sourceFileUrl: string | null = null;
        if (fields.data.noteKind === 'voice') {
          if (
            !request.file ||
            fields.data.mediaDurationSeconds === null ||
            fields.data.mediaDurationSeconds > MAX_AUDIO_SECONDS
          ) {
            return sendApiError(response, {
              status: 400,
              code: 'CONFERENCE_VOICE_REQUIRED',
              message:
                'Choose a voice memo no longer than 60 seconds and include its duration.',
            });
          }
          try {
            const validated = validateUpload({
              originalFilename: request.file.originalname,
              mimeType: request.file.mimetype,
              buffer: request.file.buffer,
              captureKind: 'voice',
            });
            buffer = request.file.buffer;
            originalFilename = request.file.originalname;
            mimeType = validated.mimeType;
            const relativePath = path.join(
              'conferences',
              conference.id,
              validated.safeFilename
            );
            filePath = path.join(config.storagePath, relativePath);
            fs.mkdirSync(path.dirname(filePath), { recursive: true });
            fs.writeFileSync(filePath, buffer, { flag: 'wx' });
            sourceFileUrl = storageUrl(relativePath);
          } catch (error) {
            if (error instanceof UploadValidationError) {
              return sendApiError(response, {
                status: 415,
                code: error.code,
                message:
                  'Use a WAV, MP3, M4A, or WebM voice memo whose file type matches its contents.',
              });
            }
            throw error;
          }
        } else if (request.file) {
          return sendApiError(response, {
            status: 400,
            code: 'TYPED_CONFERENCE_FILE_INVALID',
            message: 'Typed conference notes cannot include a voice file.',
          });
        }

        try {
          const processed = await processConferenceNotes({
            config,
            conferenceId: conference.id,
            noteKind: fields.data.noteKind,
            typedNotes: fields.data.typedNotes,
            buffer,
            originalFilename,
            mimeType,
            sourceDiscussionItems: sourceDiscussionItems(database, conference),
          });
          const timestamp = now().toISOString();
          try {
            database.exec('BEGIN IMMEDIATE');
            database
              .prepare(
                `UPDATE conferences
                 SET status = 'processed',
                     note_kind = ?,
                     raw_notes = ?,
                     corrected_notes = NULL,
                     original_filename = ?,
                     mime_type = ?,
                     source_file_url = ?,
                     media_duration_seconds = ?,
                     transcript_segments_json = ?,
                     uncertain_spans_json = ?,
                     proposed_decisions_json = ?,
                     proposed_action_items_json = ?,
                     processed_at = ?,
                     updated_at = ?
                 WHERE id = ?`
              )
              .run(
                fields.data.noteKind,
                processed.rawNotes,
                originalFilename,
                mimeType,
                sourceFileUrl,
                fields.data.mediaDurationSeconds,
                JSON.stringify(processed.transcriptSegments),
                JSON.stringify(processed.uncertainSpans),
                JSON.stringify(processed.decisions),
                JSON.stringify(processed.actionItems),
                timestamp,
                timestamp,
                conference.id
              );
            database
              .prepare(
                `INSERT INTO activity_log (
                  id, resident_id, actor_id, action, target_id, created_at
                ) VALUES (?, ?, ?, 'conference_notes_processed', ?, ?)`
              )
              .run(
                uuid(),
                conference.residentId,
                actor.id,
                conference.id,
                timestamp
              );
            database.exec('COMMIT');
          } catch (error) {
            try {
              database.exec('ROLLBACK');
            } catch {
              // The transaction may have failed before it opened.
            }
            throw error;
          }
          return response.json({
            conference: getConference(database, conference.id),
          });
        } catch (error) {
          if (filePath && fs.existsSync(filePath)) {
            fs.rmSync(path.dirname(filePath), { recursive: true, force: true });
          }
          if (error instanceof ConferenceProcessingError) {
            return sendApiError(response, {
              status: 422,
              code: 'CONFERENCE_PROCESSING_FAILED',
              message: error.message,
              retryable: !config.fixtureMode,
            });
          }
          throw error;
        }
      })().catch((error: unknown) => {
        console.error('[conference-process] unexpected failure', error);
        if (!response.headersSent) {
          sendApiError(response, {
            status: 500,
            code: 'CONFERENCE_PROCESSING_FAILED',
            message:
              'The conference notes were not saved. Review the source and try again.',
            retryable: true,
          });
        }
      });
    });
  });

  router.post('/:conferenceId/confirm-outcomes', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const conference = getConference(database, request.params.conferenceId);
    if (!conference) {
      return sendApiError(response, {
        status: 404,
        code: 'CONFERENCE_NOT_FOUND',
        message: 'Care conference not found.',
      });
    }
    if (
      !requireResidentAccess(
        database,
        actor.id,
        conference.residentId,
        response
      )
    ) {
      return;
    }
    if (!requireCoordinator(actor, response)) return;
    if (conference.status !== 'processed') {
      return sendApiError(response, {
        status: 409,
        code: 'CONFERENCE_NOT_READY',
        message:
          'Process and review the conference notes before confirming outcomes.',
      });
    }
    const body = ConfirmConferenceRequestSchema.safeParse(request.body);
    if (!body.success) {
      return sendApiError(response, {
        status: 400,
        code: 'INVALID_CONFERENCE_CONFIRMATION',
        message:
          'Check the conference wording, owners, and dates before confirmation.',
      });
    }
    if (body.data.decisions.length + body.data.actionItems.length === 0) {
      return sendApiError(response, {
        status: 422,
        code: 'CONFERENCE_OUTCOME_REQUIRED',
        message:
          'Keep at least one source-backed decision or action before confirmation.',
      });
    }
    const knownDecisionIds = new Set(
      conference.proposedDecisions.map((item) => item.id)
    );
    const knownActionIds = new Set(
      conference.proposedActionItems.map((item) => item.id)
    );
    if (
      body.data.decisions.some((item) => !knownDecisionIds.has(item.id)) ||
      body.data.actionItems.some((item) => !knownActionIds.has(item.id))
    ) {
      return sendApiError(response, {
        status: 422,
        code: 'UNREVIEWED_CONFERENCE_PROPOSAL',
        message:
          'Only proposals extracted from these conference notes can be confirmed.',
      });
    }
    const sourceLinksChanged = [
      ...body.data.decisions.map((item) => ({
        confirmed: item,
        proposed: conference.proposedDecisions.find(
          (proposal) => proposal.id === item.id
        ),
      })),
      ...body.data.actionItems.map((item) => ({
        confirmed: item,
        proposed: conference.proposedActionItems.find(
          (proposal) => proposal.id === item.id
        ),
      })),
    ].some(
      ({ confirmed, proposed }) =>
        proposed?.sourceDiscussionItemId !==
        confirmed.sourceDiscussionItemId
    );
    if (sourceLinksChanged) {
      return sendApiError(response, {
        status: 422,
        code: 'CONFERENCE_SOURCE_LINK_CHANGED',
        message:
          'A conference outcome cannot be reassigned to a different source discussion item.',
      });
    }
    if (
      !validResolvedUncertainty(
        conference,
        body.data.correctedNotes,
        body.data.resolvedUncertainties
      )
    ) {
      return sendApiError(response, {
        status: 422,
        code: 'CONFERENCE_UNCERTAINTY_UNRESOLVED',
        message:
          'Listen to the source and correct every unclear transcript segment before confirmation.',
      });
    }
    if (
      !validConfirmationWording(
        body.data.correctedNotes,
        body.data.decisions,
        body.data.actionItems
      )
    ) {
      return sendApiError(response, {
        status: 422,
        code: 'CONFERENCE_WORDING_NOT_SOURCE_BACKED',
        message:
          'Every decision, action, owner, and written date must appear in the corrected conference notes.',
      });
    }

    const timestamp = now().toISOString();
    try {
      database.exec('BEGIN IMMEDIATE');
      const insertDecision = database.prepare(
        `INSERT INTO conference_decisions (
          id, conference_id, resident_id, decision_as_written,
          source_discussion_item_id, source_discussion_item_label_as_written,
          confirmed_by_actor_id, confirmed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const decision of body.data.decisions) {
        insertDecision.run(
          decision.id,
          conference.id,
          conference.residentId,
          decision.decisionAsWritten,
          decision.sourceDiscussionItemId,
          decision.sourceDiscussionItemLabelAsWritten,
          actor.id,
          timestamp
        );
      }

      const insertAction = database.prepare(
        `INSERT INTO action_items (
          id, conference_id, resident_id, action_as_written,
          responsible_discipline, responsible_person_as_written,
          due_date_as_written, due_date_iso, source_discussion_item_id,
          source_discussion_item_label_as_written, status,
          confirmed_by_actor_id, confirmed_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`
      );
      const insertActionEvent = database.prepare(
        `INSERT INTO action_item_events (
          id, action_item_id, actor_id, from_status, to_status, created_at
        ) VALUES (?, ?, ?, NULL, 'open', ?)`
      );
      for (const action of body.data.actionItems) {
        insertAction.run(
          action.id,
          conference.id,
          conference.residentId,
          action.actionAsWritten,
          action.responsibleDiscipline,
          action.responsiblePersonAsWritten,
          action.dueDateAsWritten,
          action.dueDateIso,
          action.sourceDiscussionItemId,
          action.sourceDiscussionItemLabelAsWritten,
          actor.id,
          timestamp,
          timestamp
        );
        insertActionEvent.run(uuid(), action.id, actor.id, timestamp);
      }
      database
        .prepare(
          `UPDATE conferences
           SET status = 'confirmed',
               corrected_notes = ?,
               uncertain_spans_json = ?,
               confirmed_by_actor_id = ?,
               confirmed_at = ?,
               updated_at = ?
           WHERE id = ?`
        )
        .run(
          body.data.correctedNotes,
          JSON.stringify(
            conference.uncertainSpans.map((span) => ({
              ...span,
              resolved: true,
            }))
          ),
          actor.id,
          timestamp,
          timestamp,
          conference.id
        );
      database
        .prepare(
          `INSERT INTO activity_log (
            id, resident_id, actor_id, action, target_id, created_at
          ) VALUES (?, ?, ?, 'conference_outcomes_confirmed', ?, ?)`
        )
        .run(
          uuid(),
          conference.residentId,
          actor.id,
          conference.id,
          timestamp
        );
      database
        .prepare('UPDATE residents SET updated_at = ? WHERE id = ?')
        .run(timestamp, conference.residentId);
      database.exec('COMMIT');
    } catch (error) {
      try {
        database.exec('ROLLBACK');
      } catch {
        // The transaction may have failed before it opened.
      }
      return sendApiError(response, {
        status: 500,
        code: 'CONFERENCE_CONFIRMATION_FAILED',
        message:
          'Nothing was confirmed. Review the conference outcomes and try again.',
        retryable: true,
      });
    }
    return response.status(201).json({
      conference: getConference(database, conference.id),
    });
  });

  return router;
}

export function createActionItemsRouter(
  database: DatabaseSync,
  now: () => Date
): Router {
  const router = Router();

  router.patch('/:actionItemId', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const row = database
      .prepare(
        `SELECT
           id, conference_id, resident_id, action_as_written,
           responsible_discipline, responsible_person_as_written,
           due_date_as_written, due_date_iso, source_discussion_item_id,
           source_discussion_item_label_as_written, status,
           confirmed_by_actor_id, confirmed_at, updated_at
         FROM action_items
         WHERE id = ?`
      )
      .get(request.params.actionItemId) as unknown as ActionRow | undefined;
    if (!row) {
      return sendApiError(response, {
        status: 404,
        code: 'ACTION_ITEM_NOT_FOUND',
        message: 'Conference action item not found.',
      });
    }
    if (!requireResidentAccess(database, actor.id, row.resident_id, response))
      return;
    if (actor.mode !== 'specialist') {
      return sendApiError(response, {
        status: 403,
        code: 'STAFF_ACTION_REQUIRED',
        message:
          'Only an assigned facility staff role can update conference action status.',
      });
    }
    if (
      actor.discipline !== 'coordinator' &&
      actor.discipline !== row.responsible_discipline
    ) {
      return sendApiError(response, {
        status: 403,
        code: 'ACTION_OWNER_REQUIRED',
        message:
          'Only the responsible discipline or conference coordinator can update this action.',
      });
    }
    const body = UpdateActionItemSchema.safeParse(request.body);
    if (!body.success) {
      return sendApiError(response, {
        status: 400,
        code: 'INVALID_ACTION_STATUS',
        message:
          'Choose open, acknowledged, completed, or cancelled.',
      });
    }
    if (body.data.status === row.status) {
      return response.json({ actionItem: mapAction(database, row) });
    }
    const timestamp = now().toISOString();
    try {
      database.exec('BEGIN IMMEDIATE');
      database
        .prepare(
          'UPDATE action_items SET status = ?, updated_at = ? WHERE id = ?'
        )
        .run(body.data.status, timestamp, row.id);
      database
        .prepare(
          `INSERT INTO action_item_events (
            id, action_item_id, actor_id, from_status, to_status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(uuid(), row.id, actor.id, row.status, body.data.status, timestamp);
      database
        .prepare(
          `INSERT INTO activity_log (
            id, resident_id, actor_id, action, target_id, created_at
          ) VALUES (?, ?, ?, 'action_item_status_changed', ?, ?)`
        )
        .run(uuid(), row.resident_id, actor.id, row.id, timestamp);
      database.exec('COMMIT');
    } catch (error) {
      try {
        database.exec('ROLLBACK');
      } catch {
        // The transaction may have failed before it opened.
      }
      return sendApiError(response, {
        status: 500,
        code: 'ACTION_STATUS_UPDATE_FAILED',
        message: 'The action status was not changed. Try again.',
        retryable: true,
      });
    }
    const updated = database
      .prepare(
        `SELECT
           id, conference_id, resident_id, action_as_written,
           responsible_discipline, responsible_person_as_written,
           due_date_as_written, due_date_iso, source_discussion_item_id,
           source_discussion_item_label_as_written, status,
           confirmed_by_actor_id, confirmed_at, updated_at
         FROM action_items
         WHERE id = ?`
      )
      .get(row.id) as unknown as ActionRow;
    return response.json({ actionItem: mapAction(database, updated) });
  });

  return router;
}
