import type { DatabaseSync } from 'node:sqlite';
import type { Request, Response } from 'express';

import { DemoActorSchema, type DemoActor } from '../contracts';
import { sendApiError } from './errors';

const ACTOR_HEADER = 'x-demo-actor-id';

interface DemoActorRow {
  id: string;
  display_name: string;
  mode: 'self' | 'caregiver' | 'specialist';
  discipline: DemoActor['discipline'];
}

export function requireDemoActor(
  database: DatabaseSync,
  request: Request,
  response: Response
): DemoActor | null {
  const actorId = request.header(ACTOR_HEADER);
  if (!actorId) {
    sendApiError(response, {
      status: 401,
      code: 'DEMO_ACTOR_REQUIRED',
      message: 'Choose a demo role before opening a resident record.',
    });
    return null;
  }

  const row = database
    .prepare('SELECT id, display_name, mode, discipline FROM demo_actors WHERE id = ?')
    .get(actorId) as unknown as DemoActorRow | undefined;
  if (!row) {
    sendApiError(response, {
      status: 401,
      code: 'DEMO_ACTOR_INVALID',
      message: 'The selected demo role is not available.',
    });
    return null;
  }

  return DemoActorSchema.parse({
    id: row.id,
    displayName: row.display_name,
    mode: row.mode,
    discipline: row.discipline,
  });
}

export function actorCanAccessResident(
  database: DatabaseSync,
  actorId: string,
  residentId: string
): boolean {
  return Boolean(
    database
      .prepare(
        `SELECT 1
         FROM resident_assignments
         WHERE actor_id = ? AND resident_id = ?`
      )
      .get(actorId, residentId)
  );
}

export function requireResidentAccess(
  database: DatabaseSync,
  actorId: string,
  residentId: string,
  response: Response
): boolean {
  if (actorCanAccessResident(database, actorId, residentId)) {
    return true;
  }
  sendApiError(response, {
    status: 403,
    code: 'RESIDENT_ACCESS_DENIED',
    message: 'This resident is not assigned to the selected demo role.',
  });
  return false;
}
