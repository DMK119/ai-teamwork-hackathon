import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../app';
import type { AppConfig } from '../config';
import { createDatabase, resetDemoDatabase } from '../db';
import { DEMO_ACTORS, DEMO_RESIDENTS } from '../db/seed';

describe('Care Circle foundation', () => {
  let temporaryDirectory: string;
  let database: DatabaseSync;
  let config: AppConfig;

  beforeEach(() => {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'care-circle-foundation-'));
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

  it('reports service health without exposing credentials', async () => {
    const response = await request(createApp({ database, config })).get('/health').expect(200);
    expect(response.body).toEqual({
      ok: true,
      service: 'care-circle-translator',
      fixtureMode: true,
      mistralConfigured: false,
      schemaVersion: 9,
    });
    expect(JSON.stringify(response.body)).not.toContain('apiKey');
  });

  it('seeds demo actors and returns only residents assigned to the selected role', async () => {
    const app = createApp({ database, config });
    const actors = await request(app).get('/api/demo-actors').expect(200);
    expect(actors.body.actors).toHaveLength(DEMO_ACTORS.length);

    const specialist = await request(app)
      .get('/api/residents')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(200);
    expect(specialist.body.residents.map((resident: { id: string }) => resident.id).sort()).toEqual(
      DEMO_RESIDENTS.map((resident) => resident.id).sort()
    );

    const self = await request(app)
      .get('/api/residents')
      .set('X-Demo-Actor-Id', 'self-demo')
      .expect(200);
    expect(self.body.residents).toHaveLength(4);
    expect(self.body.residents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'resident-a-medication',
          displayName: 'Margaret Lewis',
          roomLabel: 'Banksia · Room 12',
          relationshipLabel: 'My record',
        }),
        expect.objectContaining({
          id: 'resident-b-translation',
          relationshipLabel: 'Family member',
        }),
      ])
    );

    const caregiver = await request(app)
      .get('/api/residents')
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .expect(200);
    expect(caregiver.body.residents).toHaveLength(3);
    expect(caregiver.body.residents[0]).toMatchObject({
      id: 'resident-d-uncertainty',
      preferredLanguage: 'en',
      documentCount: 0,
      medicationCount: 0,
      openFlagCount: 0,
    });
    expect(caregiver.body.residents.some((resident: { id: string }) =>
      resident.id === 'resident-b-translation'
    )).toBe(true);
  });

  it('rejects missing demo identity and unassigned resident access', async () => {
    const app = createApp({ database, config });
    const noActor = await request(app).get('/api/residents').expect(401);
    expect(noActor.body.error.code).toBe('DEMO_ACTOR_REQUIRED');

    const unassigned = await request(app)
      .get('/api/residents/resident-a-medication')
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .expect(403);
    expect(unassigned.body).toEqual({
      error: {
        code: 'RESIDENT_ACCESS_DENIED',
        message: 'This resident is not assigned to the selected demo role.',
        retryable: false,
      },
    });
  });

  it('returns resident metrics through the stable contract', async () => {
    const response = await request(createApp({ database, config }))
      .get('/api/residents/resident-b-translation')
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .expect(200);
    expect(response.body.resident).toMatchObject({
      id: 'resident-b-translation',
      preferredLanguage: 'zh-CN',
      documentCount: 0,
      medicationCount: 0,
      openFlagCount: 0,
    });
  });

  it('returns the stable error envelope for missing resources and routes', async () => {
    const app = createApp({ database, config });
    const missingDocument = await request(app)
      .get('/api/documents/not-a-document')
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .expect(404);
    expect(missingDocument.body.error.code).toBe('DOCUMENT_NOT_FOUND');

    const missingRoute = await request(app).get('/api/legacy-route').expect(404);
    expect(missingRoute.body.error.code).toBe('ROUTE_NOT_FOUND');

    const removedConferenceRoute = await request(app)
      .post('/api/residents/resident-a-medication/conferences')
      .set('X-Demo-Actor-Id', 'specialist-coordinator-demo')
      .send({})
      .expect(404);
    expect(removedConferenceRoute.body.error.code).toBe('ROUTE_NOT_FOUND');

    const removedOutcomeRoute = await request(app)
      .post('/api/conferences/not-a-conference/process-notes')
      .set('X-Demo-Actor-Id', 'specialist-coordinator-demo')
      .send({})
      .expect(404);
    expect(removedOutcomeRoute.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('resets idempotently on consecutive runs', () => {
    database.prepare('UPDATE residents SET display_name = ? WHERE id = ?').run(
      'Changed during a demo',
      'resident-a-medication'
    );

    resetDemoDatabase(database);
    resetDemoDatabase(database);

    const rows = database.prepare('SELECT id, display_name FROM residents ORDER BY demo_key').all() as Array<{
      id: string;
      display_name: string;
    }>;
    expect(rows).toHaveLength(4);
    expect(rows.find((row) => row.id === 'resident-a-medication')).toEqual({
      id: 'resident-a-medication',
      display_name: 'Margaret Lewis',
    });
  });

  it('creates the required tables, foreign keys and query indexes', () => {
    const tables = database
      .prepare(
        `SELECT name
         FROM sqlite_schema
         WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
         ORDER BY name`
      )
      .all() as Array<{ name: string }>;

    expect(tables.map((row) => row.name)).toEqual(
      expect.arrayContaining([
        'demo_actors',
        'residents',
        'resident_assignments',
        'document_drafts',
        'documents',
        'medication_claims',
        'care_instruction_claims',
        'lab_result_claims',
        'translations',
        'reconciliation_runs',
        'reconciliation_flags',
        'interaction_rules',
        'briefing_packs',
        'conferences',
        'conference_decisions',
        'action_items',
        'action_item_events',
        'activity_log',
      ])
    );
    expect(database.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
    expect(database.prepare('SELECT COUNT(*) AS count FROM interaction_rules').get()).toEqual({
      count: 1,
    });

    const plan = database
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT *
         FROM reconciliation_flags
         WHERE resident_id = ? AND status = 'open'`
      )
      .all('resident-a-medication') as Array<{ detail: string }>;
    expect(plan.some((row) => row.detail.includes('idx_reconciliation_flags_resident_open'))).toBe(true);

    const assignmentPlan = database
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT * FROM resident_assignments
         WHERE actor_id = ? AND resident_id = ?`
      )
      .all('caregiver-demo', 'resident-b-translation') as Array<{ detail: string }>;
    expect(assignmentPlan.some((row) => row.detail.includes('PRIMARY KEY'))).toBe(true);
  });
});
