import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../app';
import type { AppConfig } from '../config';
import { createDatabase, resetDemoDatabase } from '../db';
import { DEMO_CASES } from '../db/seed';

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
      schemaVersion: 1,
    });
    expect(JSON.stringify(response.body)).not.toContain('apiKey');
  });

  it('seeds exactly four stable synthetic cases', async () => {
    const response = await request(createApp({ database, config })).get('/api/cases').expect(200);
    expect(response.body.cases).toHaveLength(4);
    expect(response.body.cases.map((careCase: { id: string }) => careCase.id)).toEqual(
      DEMO_CASES.map((careCase) => careCase.id)
    );
    expect(response.body.cases[1]).toMatchObject({
      id: 'case-b-translation',
      preferredLanguage: 'zh-CN',
      documentCount: 0,
      medicationCount: 0,
      openFlagCount: 0,
    });
  });

  it('returns the stable error envelope for missing resources and routes', async () => {
    const app = createApp({ database, config });
    const missingCase = await request(app).get('/api/cases/not-a-case').expect(404);
    expect(missingCase.body).toEqual({
      error: {
        code: 'CASE_NOT_FOUND',
        message: 'Care case not found.',
        retryable: false,
      },
    });

    const missingRoute = await request(app).get('/api/legacy-route').expect(404);
    expect(missingRoute.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('resets idempotently on consecutive runs', () => {
    database.prepare('UPDATE care_cases SET display_name = ? WHERE id = ?').run(
      'Changed during a demo',
      'case-a-medication'
    );

    resetDemoDatabase(database);
    resetDemoDatabase(database);

    const rows = database.prepare('SELECT id, display_name FROM care_cases ORDER BY demo_key').all() as Array<{
      id: string;
      display_name: string;
    }>;
    expect(rows).toHaveLength(4);
    expect(rows.find((row) => row.id === 'case-a-medication')).toEqual({
      id: 'case-a-medication',
      display_name: 'Case A · Medication questions',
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
        'care_cases',
        'document_drafts',
        'documents',
        'medication_claims',
        'care_instruction_claims',
        'lab_result_claims',
        'translations',
        'reconciliation_runs',
        'reconciliation_flags',
        'interaction_rules',
        'activity_log',
      ])
    );
    expect(database.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });

    const plan = database
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT *
         FROM reconciliation_flags
         WHERE case_id = ? AND status = 'open'`
      )
      .all('case-a-medication') as Array<{ detail: string }>;
    expect(plan.some((row) => row.detail.includes('idx_reconciliation_flags_case_open'))).toBe(true);
  });
});
