export const SCHEMA_VERSION = 5;

export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS schema_metadata (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS demo_actors (
    id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('self', 'caregiver', 'specialist')),
    discipline TEXT CHECK (discipline IN (
      'registered_nurse',
      'physiotherapy',
      'dietetics',
      'general_practice',
      'pharmacy',
      'coordinator'
    )),
    created_at TEXT NOT NULL,
    CHECK (
      (mode = 'specialist' AND discipline IS NOT NULL)
      OR (mode <> 'specialist' AND discipline IS NULL)
    )
  )`,
  `CREATE TABLE IF NOT EXISTS residents (
    id TEXT PRIMARY KEY,
    demo_key TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    preferred_language TEXT NOT NULL CHECK (preferred_language IN ('en', 'zh-CN')),
    room_label TEXT NOT NULL,
    next_conference_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS resident_assignments (
    actor_id TEXT NOT NULL REFERENCES demo_actors(id) ON DELETE CASCADE,
    resident_id TEXT NOT NULL REFERENCES residents(id) ON DELETE CASCADE,
    relationship_label TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (actor_id, resident_id)
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS document_drafts (
    id TEXT PRIMARY KEY,
    resident_id TEXT NOT NULL REFERENCES residents(id) ON DELETE CASCADE,
    created_by_actor_id TEXT NOT NULL REFERENCES demo_actors(id),
    discipline TEXT CHECK (discipline IN (
      'registered_nurse',
      'physiotherapy',
      'dietetics',
      'general_practice',
      'pharmacy',
      'coordinator'
    )),
    capture_kind TEXT NOT NULL CHECK (capture_kind IN ('photo', 'document', 'voice', 'typed')),
    capture_context TEXT NOT NULL CHECK (capture_context IN (
      'handwritten_note',
      'medication_chart',
      'whiteboard',
      'care_document',
      'voice_memo',
      'typed_observation'
    )),
    media_duration_seconds REAL CHECK (media_duration_seconds IS NULL OR media_duration_seconds > 0),
    transcript_segments_json TEXT NOT NULL DEFAULT '[]',
    processing_status TEXT NOT NULL CHECK (processing_status IN ('processing', 'ready', 'error')),
    document_type TEXT NOT NULL CHECK (document_type IN (
      'after_visit_summary',
      'discharge_summary',
      'prescription_label',
      'pill_bottle_label',
      'laboratory_result',
      'referral_follow_up',
      'other'
    )),
    provider_as_written TEXT,
    specialty_as_written TEXT,
    document_date_as_written TEXT,
    original_filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    source_file_url TEXT NOT NULL,
    raw_text TEXT NOT NULL DEFAULT '',
    extraction_confidence TEXT NOT NULL CHECK (extraction_confidence IN ('high', 'medium', 'low', 'uncertain')),
    uncertain_spans_json TEXT NOT NULL DEFAULT '[]',
    provenance_json TEXT NOT NULL DEFAULT '[]',
    proposed_claims_json TEXT NOT NULL DEFAULT '{"medications":[],"instructions":[],"labResults":[]}',
    proposed_observations_json TEXT NOT NULL DEFAULT '[]',
    processing_error TEXT,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    resident_id TEXT NOT NULL REFERENCES residents(id) ON DELETE CASCADE,
    created_by_actor_id TEXT NOT NULL REFERENCES demo_actors(id),
    confirmed_by_actor_id TEXT NOT NULL REFERENCES demo_actors(id),
    discipline TEXT CHECK (discipline IN (
      'registered_nurse',
      'physiotherapy',
      'dietetics',
      'general_practice',
      'pharmacy',
      'coordinator'
    )),
    capture_kind TEXT NOT NULL CHECK (capture_kind IN ('photo', 'document', 'voice', 'typed')),
    capture_context TEXT NOT NULL CHECK (capture_context IN (
      'handwritten_note',
      'medication_chart',
      'whiteboard',
      'care_document',
      'voice_memo',
      'typed_observation'
    )),
    media_duration_seconds REAL CHECK (media_duration_seconds IS NULL OR media_duration_seconds > 0),
    transcript_segments_json TEXT NOT NULL DEFAULT '[]',
    document_type TEXT NOT NULL CHECK (document_type IN (
      'after_visit_summary',
      'discharge_summary',
      'prescription_label',
      'pill_bottle_label',
      'laboratory_result',
      'referral_follow_up',
      'other'
    )),
    provider_as_written TEXT,
    specialty_as_written TEXT,
    document_date_as_written TEXT,
    original_filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    source_file_url TEXT NOT NULL,
    raw_text TEXT NOT NULL,
    extraction_confidence TEXT NOT NULL CHECK (extraction_confidence IN ('high', 'medium', 'low', 'uncertain')),
    provenance_json TEXT NOT NULL DEFAULT '[]',
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
    confirmed_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS medication_claims (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    name_as_written TEXT NOT NULL,
    normalized_name TEXT,
    dose_as_written TEXT,
    route_as_written TEXT,
    frequency_as_written TEXT,
    timing_as_written TEXT,
    food_instruction_as_written TEXT,
    status TEXT NOT NULL CHECK (status IN ('start', 'continue', 'stop', 'unclear')),
    indication_as_written TEXT,
    prescriber_as_written TEXT,
    confidence TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low', 'uncertain')),
    source_page INTEGER,
    source_block_ids_json TEXT NOT NULL DEFAULT '[]'
  )`,
  `CREATE TABLE IF NOT EXISTS care_instruction_claims (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    instruction_as_written TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('medication', 'monitoring', 'appointment', 'test', 'referral', 'other')),
    state TEXT NOT NULL CHECK (state IN ('planned', 'completed', 'cancelled', 'unclear')),
    due_date_as_written TEXT,
    due_date_iso TEXT,
    responsible_party_as_written TEXT,
    confidence TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low', 'uncertain')),
    source_page INTEGER,
    source_block_ids_json TEXT NOT NULL DEFAULT '[]'
  )`,
  `CREATE TABLE IF NOT EXISTS lab_result_claims (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    test_name_as_written TEXT NOT NULL,
    value_as_written TEXT NOT NULL,
    unit_as_written TEXT,
    reference_range_as_written TEXT,
    collection_date_as_written TEXT,
    confidence TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low', 'uncertain')),
    source_page INTEGER,
    source_block_ids_json TEXT NOT NULL DEFAULT '[]'
  )`,
  `CREATE TABLE IF NOT EXISTS observation_claims (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    category TEXT NOT NULL CHECK (category IN (
      'medication',
      'nutrition_weight',
      'mobility_falls',
      'symptoms_general',
      'tests_monitoring',
      'appointments_referrals',
      'care_instruction'
    )),
    text_as_written TEXT NOT NULL,
    value_as_written TEXT,
    unit_as_written TEXT,
    observed_date_as_written TEXT,
    confidence TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low', 'uncertain')),
    source_page INTEGER,
    source_block_ids_json TEXT NOT NULL DEFAULT '[]'
  )`,
  `CREATE TABLE IF NOT EXISTS translations (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    language TEXT NOT NULL CHECK (language IN ('en', 'zh-CN')),
    document_revision INTEGER NOT NULL,
    output_json TEXT NOT NULL,
    model TEXT NOT NULL,
    readability_grade REAL,
    created_at TEXT NOT NULL,
    UNIQUE(document_id, language, document_revision)
  )`,
  `CREATE TABLE IF NOT EXISTS interaction_rules (
    id TEXT PRIMARY KEY,
    medicine_a TEXT NOT NULL,
    medicine_b TEXT NOT NULL,
    explanation TEXT NOT NULL,
    source_title TEXT NOT NULL,
    source_url TEXT NOT NULL,
    source_version TEXT NOT NULL,
    reviewed_at TEXT NOT NULL,
    UNIQUE(medicine_a, medicine_b, source_version)
  )`,
  `CREATE TABLE IF NOT EXISTS reconciliation_runs (
    id TEXT PRIMARY KEY,
    resident_id TEXT NOT NULL REFERENCES residents(id) ON DELETE CASCADE,
    input_document_ids_json TEXT NOT NULL,
    model TEXT NOT NULL,
    evaluation_date TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS reconciliation_flags (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES reconciliation_runs(id) ON DELETE CASCADE,
    resident_id TEXT NOT NULL REFERENCES residents(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN (
      'different_dose',
      'different_frequency',
      'conflicting_timing',
      'start_stop_conflict',
      'possible_duplicate',
      'possible_interaction',
      'missing_follow_up',
      'unclear_source'
    )),
    review_priority TEXT NOT NULL CHECK (review_priority IN ('high', 'medium', 'low')),
    headline TEXT NOT NULL,
    explanation TEXT NOT NULL,
    question_to_ask TEXT NOT NULL,
    document_ids_json TEXT NOT NULL,
    claim_ids_json TEXT NOT NULL,
    interaction_rule_id TEXT REFERENCES interaction_rules(id),
    status TEXT NOT NULL CHECK (status IN ('open', 'reviewed', 'dismissed')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS activity_log (
    id TEXT PRIMARY KEY,
    resident_id TEXT NOT NULL REFERENCES residents(id) ON DELETE CASCADE,
    actor_id TEXT REFERENCES demo_actors(id),
    action TEXT NOT NULL,
    target_id TEXT,
    created_at TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_assignments_resident_actor ON resident_assignments(resident_id, actor_id)',
  'CREATE INDEX IF NOT EXISTS idx_document_drafts_resident_status ON document_drafts(resident_id, processing_status)',
  'CREATE INDEX IF NOT EXISTS idx_document_drafts_expiry ON document_drafts(expires_at)',
  'CREATE INDEX IF NOT EXISTS idx_documents_resident_created ON documents(resident_id, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_medication_claims_document ON medication_claims(document_id)',
  'CREATE INDEX IF NOT EXISTS idx_medication_claims_normalized_name ON medication_claims(normalized_name)',
  'CREATE INDEX IF NOT EXISTS idx_instructions_document_due_date ON care_instruction_claims(document_id, due_date_iso)',
  'CREATE INDEX IF NOT EXISTS idx_lab_results_document ON lab_result_claims(document_id)',
  'CREATE INDEX IF NOT EXISTS idx_observations_document_category ON observation_claims(document_id, category)',
  'CREATE INDEX IF NOT EXISTS idx_reconciliation_runs_resident_created ON reconciliation_runs(resident_id, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_reconciliation_flags_run ON reconciliation_flags(run_id)',
  `CREATE INDEX IF NOT EXISTS idx_reconciliation_flags_resident_open
   ON reconciliation_flags(resident_id, status)
   WHERE status = 'open'`,
  'CREATE INDEX IF NOT EXISTS idx_activity_resident_created ON activity_log(resident_id, created_at)',
] as const;

export const DROP_SCHEMA_STATEMENTS = [
  'DROP TABLE IF EXISTS activity_log',
  'DROP TABLE IF EXISTS reconciliation_flags',
  'DROP TABLE IF EXISTS reconciliation_runs',
  'DROP TABLE IF EXISTS interaction_rules',
  'DROP TABLE IF EXISTS translations',
  'DROP TABLE IF EXISTS lab_result_claims',
  'DROP TABLE IF EXISTS observation_claims',
  'DROP TABLE IF EXISTS care_instruction_claims',
  'DROP TABLE IF EXISTS medication_claims',
  'DROP TABLE IF EXISTS documents',
  'DROP TABLE IF EXISTS document_drafts',
  'DROP TABLE IF EXISTS resident_assignments',
  'DROP TABLE IF EXISTS residents',
  'DROP TABLE IF EXISTS demo_actors',
  'DROP TABLE IF EXISTS care_cases',
  'DROP TABLE IF EXISTS schema_metadata',
] as const;
