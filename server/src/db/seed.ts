import type { DatabaseSync } from 'node:sqlite';

interface DemoCaseSeed {
  id: string;
  demoKey: string;
  displayName: string;
  description: string;
  preferredLanguage: 'en' | 'zh-CN';
}

export const DEMO_CASES: readonly DemoCaseSeed[] = [
  {
    id: 'case-a-medication',
    demoKey: 'medication-hidden-signal',
    displayName: 'Case A · Medication questions',
    description: 'A possible interaction and two different recorded doses across three source documents.',
    preferredLanguage: 'en',
  },
  {
    id: 'case-b-translation',
    demoKey: 'simplified-chinese',
    displayName: 'Case B · Plain-language translation',
    description: 'A discharge summary and pharmacy label explained in Simplified Chinese.',
    preferredLanguage: 'zh-CN',
  },
  {
    id: 'case-c-follow-up',
    demoKey: 'lost-follow-up',
    displayName: 'Case C · Follow-up question',
    description: 'A past-due test is absent from later records and should be confirmed with the care team.',
    preferredLanguage: 'en',
  },
  {
    id: 'case-d-uncertainty',
    demoKey: 'ocr-uncertainty',
    displayName: 'Case D · Check an unclear scan',
    description: 'A low-quality label has an uncertain dose that must be corrected before confirmation.',
    preferredLanguage: 'en',
  },
] as const;

const DEMO_TIMESTAMP = '2026-07-31T00:00:00.000Z';

export function seedDemoCases(database: DatabaseSync): void {
  const insert = database.prepare(
    `INSERT INTO care_cases
      (id, demo_key, display_name, description, preferred_language, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       demo_key = excluded.demo_key,
       display_name = excluded.display_name,
       description = excluded.description,
       preferred_language = excluded.preferred_language`
  );

  for (const careCase of DEMO_CASES) {
    insert.run(
      careCase.id,
      careCase.demoKey,
      careCase.displayName,
      careCase.description,
      careCase.preferredLanguage,
      DEMO_TIMESTAMP,
      DEMO_TIMESTAMP
    );
  }
}
