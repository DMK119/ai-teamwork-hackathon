import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { DROP_SCHEMA_STATEMENTS, SCHEMA_STATEMENTS, SCHEMA_VERSION } from './db/schema';
import { seedDemoData } from './db/seed';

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
  const hasMetadata = database
    .prepare(
      `SELECT 1
       FROM sqlite_schema
       WHERE type = 'table' AND name = 'schema_metadata'`
    )
    .get();
  const storedVersion = hasMetadata
    ? (
        database
          .prepare(`SELECT value FROM schema_metadata WHERE key = 'schema_version'`)
          .get() as { value: string } | undefined
      )?.value
    : undefined;

  if (storedVersion !== undefined && storedVersion !== String(SCHEMA_VERSION)) {
    database.exec('PRAGMA foreign_keys = OFF');
    try {
      database.exec('BEGIN IMMEDIATE');
      for (const statement of DROP_SCHEMA_STATEMENTS) {
        database.exec(statement);
      }
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    } finally {
      database.exec('PRAGMA foreign_keys = ON');
    }
  }

  applySchema(database);
  seedDemoData(database);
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
    seedDemoData(database);
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  } finally {
    database.exec('PRAGMA foreign_keys = ON');
  }
  database.exec('PRAGMA optimize');
}
