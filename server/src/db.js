const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.DATABASE_PATH || './data/app.sqlite';
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS residents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    room TEXT,
    facility_id TEXT
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('specialist','nurse','family')),
    discipline TEXT
  );

  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    resident_id TEXT NOT NULL REFERENCES residents(id),
    specialist_id TEXT,
    discipline TEXT NOT NULL,
    media_type TEXT NOT NULL,
    source_file_url TEXT,
    extracted_text TEXT,
    summary TEXT,
    key_observations TEXT,   -- JSON array
    flags TEXT,               -- JSON array
    confidence TEXT,
    family_visible INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS conversation_logs (
    id TEXT PRIMARY KEY,
    resident_id TEXT NOT NULL,
    agent_type TEXT NOT NULL CHECK (agent_type IN ('nurse','family')),
    messages TEXT NOT NULL, -- JSON array
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS activity_log (
    id TEXT PRIMARY KEY,
    resident_id TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

module.exports = db;
