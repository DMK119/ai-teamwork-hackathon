import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';
import { v4 as uuid } from 'uuid';

import type { AppConfig } from '../config';
import {
  AskClinicalAgentRequestSchema,
  ClinicalConversationSchema,
  ClinicalMessageSchema,
  CreateClinicalConversationRequestSchema,
  type ClinicalAudience,
  type ClinicalConversation,
  type ClinicalMessage,
  type DemoActor,
} from '../contracts';
import { requireDemoActor, requireResidentAccess } from '../http/demoAccess';
import { sendApiError } from '../http/errors';
import {
  answerClinicalQuestion,
  ClinicalAgentError,
  type ClinicalAnswerGenerator,
} from '../services/clinicalAgent';

interface ConversationRow {
  id: string;
  resident_id: string;
  actor_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content_json: string;
  created_at: string;
}

function audienceForActor(
  database: DatabaseSync,
  actor: DemoActor,
  residentId: string
): ClinicalAudience {
  if (actor.mode === 'self') {
    const assignment = database
      .prepare(
        `SELECT relationship_label AS relationshipLabel
         FROM resident_assignments
         WHERE actor_id = ? AND resident_id = ?`
      )
      .get(actor.id, residentId) as { relationshipLabel: string } | undefined;
    return assignment?.relationshipLabel === 'My record' ? 'resident' : 'family_caregiver';
  }
  if (actor.mode === 'caregiver') return 'family_caregiver';
  return 'clinical_staff';
}

function mapMessage(row: MessageRow): ClinicalMessage {
  const content = JSON.parse(row.content_json) as Record<string, unknown>;
  return ClinicalMessageSchema.parse({
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    question: row.role === 'user' ? content.question : null,
    answer: row.role === 'assistant' ? content.answer : null,
    createdAt: row.created_at,
  });
}

function messagesForConversation(
  database: DatabaseSync,
  conversationId: string
): ClinicalMessage[] {
  const rows = database
    .prepare(
      `SELECT id, conversation_id, role, content_json, created_at
       FROM clinical_messages
       WHERE conversation_id = ?
       ORDER BY created_at, rowid`
    )
    .all(conversationId) as unknown as MessageRow[];
  return rows.map(mapMessage);
}

function mapConversation(
  database: DatabaseSync,
  row: ConversationRow,
  actor: DemoActor
): ClinicalConversation {
  return ClinicalConversationSchema.parse({
    id: row.id,
    residentId: row.resident_id,
    actorId: row.actor_id,
    title: row.title,
    audience: audienceForActor(database, actor, row.resident_id),
    messages: messagesForConversation(database, row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function findConversation(
  database: DatabaseSync,
  conversationId: string
): ConversationRow | undefined {
  return database
    .prepare(
      `SELECT id, resident_id, actor_id, title, created_at, updated_at
       FROM clinical_conversations
       WHERE id = ?`
    )
    .get(conversationId) as unknown as ConversationRow | undefined;
}

function requireConversation(
  database: DatabaseSync,
  conversationId: string,
  actor: DemoActor,
  response: Parameters<typeof sendApiError>[0]
): ConversationRow | null {
  const row = findConversation(database, conversationId);
  if (!row) {
    sendApiError(response, {
      status: 404,
      code: 'CLINICAL_CONVERSATION_NOT_FOUND',
      message: 'This clinical conversation could not be found.',
    });
    return null;
  }
  if (row.actor_id !== actor.id) {
    sendApiError(response, {
      status: 403,
      code: 'CLINICAL_CONVERSATION_ACCESS_DENIED',
      message: 'This conversation belongs to a different authorised user.',
    });
    return null;
  }
  if (!requireResidentAccess(database, actor.id, row.resident_id, response)) return null;
  return row;
}

export function createResidentClinicalConversationsRouter(
  database: DatabaseSync,
  now: () => Date
): Router {
  const router = Router();

  router.get('/:residentId/conversations', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const { residentId } = request.params;
    if (!requireResidentAccess(database, actor.id, residentId, response)) return;
    const rows = database
      .prepare(
        `SELECT id, resident_id, actor_id, title, created_at, updated_at
         FROM clinical_conversations
         WHERE actor_id = ? AND resident_id = ?
         ORDER BY updated_at DESC, rowid DESC`
      )
      .all(actor.id, residentId) as unknown as ConversationRow[];
    return response.json({
      conversations: rows.map((row) => mapConversation(database, row, actor)),
    });
  });

  router.post('/:residentId/conversations', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const { residentId } = request.params;
    if (!requireResidentAccess(database, actor.id, residentId, response)) return;
    const parsed = CreateClinicalConversationRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(response, {
        status: 400,
        code: 'INVALID_CLINICAL_CONVERSATION',
        message: 'The conversation title is invalid.',
      });
    }
    const id = uuid();
    const timestamp = now().toISOString();
    database
      .prepare(
        `INSERT INTO clinical_conversations (
          id, resident_id, actor_id, title, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        residentId,
        actor.id,
        parsed.data.title ?? 'New clinical question',
        timestamp,
        timestamp
      );
    return response.status(201).json({
      conversation: mapConversation(database, findConversation(database, id)!, actor),
    });
  });

  return router;
}

export function createClinicalConversationsRouter(
  database: DatabaseSync,
  config: AppConfig,
  now: () => Date,
  generator?: ClinicalAnswerGenerator
): Router {
  const router = Router();

  router.get('/:conversationId', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const row = requireConversation(
      database,
      request.params.conversationId,
      actor,
      response
    );
    if (!row) return;
    return response.json({ conversation: mapConversation(database, row, actor) });
  });

  router.post('/:conversationId/messages', async (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const row = requireConversation(
      database,
      request.params.conversationId,
      actor,
      response
    );
    if (!row) return;
    const parsed = AskClinicalAgentRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(response, {
        status: 400,
        code: 'INVALID_CLINICAL_QUESTION',
        message: 'Enter a question of 4,000 characters or fewer.',
      });
    }
    const resident = database
      .prepare('SELECT display_name AS displayName FROM residents WHERE id = ?')
      .get(row.resident_id) as { displayName: string } | undefined;
    if (!resident) {
      return sendApiError(response, {
        status: 404,
        code: 'RESIDENT_NOT_FOUND',
        message: 'Resident not found.',
      });
    }

    const history = messagesForConversation(database, row.id);
    const userMessageId = uuid();
    const userTimestamp = now().toISOString();
    database
      .prepare(
        `INSERT INTO clinical_messages (id, conversation_id, role, content_json, created_at)
         VALUES (?, ?, 'user', ?, ?)`
      )
      .run(userMessageId, row.id, JSON.stringify({ question: parsed.data.question }), userTimestamp);
    try {
      const answer = await answerClinicalQuestion({
        database,
        config,
        actor:
          audienceForActor(database, actor, row.resident_id) === 'family_caregiver' &&
          actor.mode === 'self'
            ? { ...actor, mode: 'caregiver' }
            : actor,
        residentId: row.resident_id,
        residentName: resident.displayName,
        question: parsed.data.question,
        history,
        generator,
      });
      const assistantTimestamp = now().toISOString();
      database.exec('BEGIN IMMEDIATE');
      try {
        database
          .prepare(
            `INSERT INTO clinical_messages (id, conversation_id, role, content_json, created_at)
             VALUES (?, ?, 'assistant', ?, ?)`
          )
          .run(uuid(), row.id, JSON.stringify({ answer }), assistantTimestamp);
        database
          .prepare(
            `UPDATE clinical_conversations
             SET title = CASE WHEN title = 'New clinical question' THEN ? ELSE title END,
                 updated_at = ?
             WHERE id = ?`
          )
          .run(parsed.data.question.slice(0, 120), assistantTimestamp, row.id);
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
      return response.status(201).json({
        conversation: mapConversation(
          database,
          findConversation(database, row.id)!,
          actor
        ),
      });
    } catch (error) {
      database.prepare('DELETE FROM clinical_messages WHERE id = ?').run(userMessageId);
      console.error(
        '[clinical-agent] answer failed',
        error instanceof Error ? error.message : 'unknown error'
      );
      return sendApiError(response, {
        status: 503,
        code: 'CLINICAL_AGENT_FAILED',
        message:
          error instanceof ClinicalAgentError
            ? error.message
            : 'The clinical assistant could not answer safely. It is safe to try again.',
        retryable: true,
      });
    }
  });

  return router;
}
