import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { DROP_SCHEMA_STATEMENTS, SCHEMA_STATEMENTS, SCHEMA_VERSION } from './db/schema';
import { seedDemoCases } from './db/seed';

export function createDatabase(databasePath: string): DatabaseSync {
  if (databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  }

  const database = new DatabaseSync(databasePath);
  database.exec('PRAGMA foreign_keys = ON');
  database.exec('PRAGMA journal_mode = WAL');
  initializeDatabase(database);
  return database;
}

function applySchema(database: DatabaseSync): void {
  for (const statement of SCHEMA_STATEMENTS) {
    database.exec(statement);
  }

  database
    .prepare(
      `INSERT INTO schema_metadata (key, value)
       VALUES ('schema_version', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run(String(SCHEMA_VERSION));
}

export function initializeDatabase(database: DatabaseSync): void {
  applySchema(database);
  seedDemoCases(database);
  database.exec('PRAGMA optimize');
}

export function resetDemoDatabase(database: DatabaseSync): void {
  database.exec('PRAGMA foreign_keys = OFF');
  try {
    database.exec('BEGIN IMMEDIATE');
    for (const statement of DROP_SCHEMA_STATEMENTS) {
      database.exec(statement);
    }
    applySchema(database);
    seedDemoCases(database);
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  } finally {
    database.exec('PRAGMA foreign_keys = ON');
  }
  database.exec('PRAGMA optimize');
}
