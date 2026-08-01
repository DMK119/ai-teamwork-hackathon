import type { DatabaseSync } from 'node:sqlite';

export type DemoDiscipline =
  | 'registered_nurse'
  | 'physiotherapy'
  | 'dietetics'
  | 'general_practice'
  | 'pharmacy'
  | 'coordinator';

export const DEMO_RESIDENTS = [
  {
    id: 'resident-a-medication',
    demoKey: 'medication-hidden-signal',
    displayName: 'Margaret Lewis',
    description: 'Medication records from multiple disciplines contain questions to reconcile.',
    preferredLanguage: 'en',
    roomLabel: 'Banksia · Room 12',
    nextConferenceAt: '2026-08-05T10:00:00.000Z',
  },
  {
    id: 'resident-b-translation',
    demoKey: 'simplified-chinese',
    displayName: 'Wei Li',
    description: 'Prefers Simplified Chinese explanations while medicine wording stays unchanged.',
    preferredLanguage: 'zh-CN',
    roomLabel: 'Wattle · Room 7',
    nextConferenceAt: '2026-08-06T14:00:00.000Z',
  },
  {
    id: 'resident-c-follow-up',
    demoKey: 'lost-follow-up',
    displayName: 'George Patel',
    description: 'A past-due follow-up is not reflected in the later care record.',
    preferredLanguage: 'en',
    roomLabel: 'Waratah · Room 3',
    nextConferenceAt: '2026-08-07T09:30:00.000Z',
  },
  {
    id: 'resident-d-uncertainty',
    demoKey: 'ocr-uncertainty',
    displayName: 'Evelyn Hart',
    description: 'A low-quality label has a dose that must be checked before confirmation.',
    preferredLanguage: 'en',
    roomLabel: 'Banksia · Room 18',
    nextConferenceAt: '2026-08-08T11:00:00.000Z',
  },
] as const;

export const DEMO_ACTORS = [
  { id: 'self-demo', displayName: 'Margaret Lewis', mode: 'self', discipline: null },
  { id: 'caregiver-demo', displayName: 'Alex Chen', mode: 'caregiver', discipline: null },
  {
    id: 'specialist-rn-demo',
    displayName: 'Samira Khan',
    mode: 'specialist',
    discipline: 'registered_nurse',
  },
  {
    id: 'specialist-physio-demo',
    displayName: 'Daniel Brooks',
    mode: 'specialist',
    discipline: 'physiotherapy',
  },
  {
    id: 'specialist-dietitian-demo',
    displayName: 'Mei Wong',
    mode: 'specialist',
    discipline: 'dietetics',
  },
  {
    id: 'specialist-gp-demo',
    displayName: 'Dr Priya Nair',
    mode: 'specialist',
    discipline: 'general_practice',
  },
  {
    id: 'specialist-pharmacist-demo',
    displayName: 'Owen Martin',
    mode: 'specialist',
    discipline: 'pharmacy',
  },
  {
    id: 'specialist-coordinator-demo',
    displayName: 'Grace Evans',
    mode: 'specialist',
    discipline: 'coordinator',
  },
] as const;

export const DEMO_ASSIGNMENTS = [
  { actorId: 'self-demo', residentId: 'resident-a-medication', relationshipLabel: 'My record' },
  { actorId: 'self-demo', residentId: 'resident-b-translation', relationshipLabel: 'Family member' },
  { actorId: 'self-demo', residentId: 'resident-c-follow-up', relationshipLabel: 'Family member' },
  { actorId: 'self-demo', residentId: 'resident-d-uncertainty', relationshipLabel: 'Family member' },
  { actorId: 'caregiver-demo', residentId: 'resident-b-translation', relationshipLabel: 'Family caregiver' },
  { actorId: 'caregiver-demo', residentId: 'resident-c-follow-up', relationshipLabel: 'Family caregiver' },
  { actorId: 'caregiver-demo', residentId: 'resident-d-uncertainty', relationshipLabel: 'Family caregiver' },
  ...DEMO_ACTORS.filter((actor) => actor.mode === 'specialist').flatMap((actor) =>
    DEMO_RESIDENTS.map((resident) => ({
      actorId: actor.id,
      residentId: resident.id,
      relationshipLabel: 'Assigned care team',
    }))
  ),
] as const;

const DEMO_TIMESTAMP = '2026-07-31T00:00:00.000Z';

export const APIXABAN_IBUPROFEN_RULE = {
  id: 'interaction-apixaban-ibuprofen-tga-2015',
  medicineA: 'apixaban',
  medicineB: 'ibuprofen',
  explanation:
    'Official product information says NSAIDs such as ibuprofen may increase bleeding risk when recorded with apixaban.',
  sourceTitle: 'TGA product information for Eliquis (apixaban)',
  sourceUrl: 'https://www.tga.gov.au/sites/default/files/auspar-apixaban-151111-pi.pdf',
  sourceVersion: 'bgpeliqu11015 · finalised 11 November 2015',
  reviewedAt: '2026-07-31',
} as const;

export function seedDemoData(database: DatabaseSync): void {
  const insertActor = database.prepare(
    `INSERT INTO demo_actors (id, display_name, mode, discipline, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       display_name = excluded.display_name,
       mode = excluded.mode,
       discipline = excluded.discipline`
  );
  for (const actor of DEMO_ACTORS) {
    insertActor.run(actor.id, actor.displayName, actor.mode, actor.discipline, DEMO_TIMESTAMP);
  }

  const insertResident = database.prepare(
    `INSERT INTO residents (
       id, demo_key, display_name, description, preferred_language, room_label,
       next_conference_at, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       demo_key = excluded.demo_key,
       display_name = excluded.display_name,
       description = excluded.description,
       preferred_language = excluded.preferred_language,
       room_label = excluded.room_label,
       next_conference_at = excluded.next_conference_at`
  );
  for (const resident of DEMO_RESIDENTS) {
    insertResident.run(
      resident.id,
      resident.demoKey,
      resident.displayName,
      resident.description,
      resident.preferredLanguage,
      resident.roomLabel,
      resident.nextConferenceAt,
      DEMO_TIMESTAMP,
      DEMO_TIMESTAMP
    );
  }

  const insertAssignment = database.prepare(
    `INSERT INTO resident_assignments (actor_id, resident_id, relationship_label, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(actor_id, resident_id) DO UPDATE SET
       relationship_label = excluded.relationship_label`
  );
  for (const assignment of DEMO_ASSIGNMENTS) {
    insertAssignment.run(
      assignment.actorId,
      assignment.residentId,
      assignment.relationshipLabel,
      DEMO_TIMESTAMP
    );
  }

  database
    .prepare(
      `INSERT INTO interaction_rules (
        id, medicine_a, medicine_b, explanation, source_title,
        source_url, source_version, reviewed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        medicine_a = excluded.medicine_a,
        medicine_b = excluded.medicine_b,
        explanation = excluded.explanation,
        source_title = excluded.source_title,
        source_url = excluded.source_url,
        source_version = excluded.source_version,
        reviewed_at = excluded.reviewed_at`
    )
    .run(
      APIXABAN_IBUPROFEN_RULE.id,
      APIXABAN_IBUPROFEN_RULE.medicineA,
      APIXABAN_IBUPROFEN_RULE.medicineB,
      APIXABAN_IBUPROFEN_RULE.explanation,
      APIXABAN_IBUPROFEN_RULE.sourceTitle,
      APIXABAN_IBUPROFEN_RULE.sourceUrl,
      APIXABAN_IBUPROFEN_RULE.sourceVersion,
      APIXABAN_IBUPROFEN_RULE.reviewedAt
    );
}
