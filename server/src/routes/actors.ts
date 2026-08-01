import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';

import { DemoActorSchema } from '../contracts';

interface ActorRow {
  id: string;
  display_name: string;
  mode: 'self' | 'caregiver' | 'specialist';
  discipline:
    | 'registered_nurse'
    | 'physiotherapy'
    | 'dietetics'
    | 'general_practice'
    | 'pharmacy'
    | 'coordinator'
    | null;
}

export function createActorsRouter(database: DatabaseSync): Router {
  const router = Router();
  router.get('/', (_request, response) => {
    const actors = (
      database
        .prepare(
          `SELECT id, display_name, mode, discipline
           FROM demo_actors
           ORDER BY
             CASE mode WHEN 'self' THEN 1 WHEN 'caregiver' THEN 2 ELSE 3 END,
             display_name`
        )
        .all() as unknown as ActorRow[]
    ).map((row) =>
      DemoActorSchema.parse({
        id: row.id,
        displayName: row.display_name,
        mode: row.mode,
        discipline: row.discipline,
      })
    );
    response.json({ actors });
  });
  return router;
}
