import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createDatabase, resetDemoDatabase } from '../db';
import { seedFixtureScenarioData } from '../db/fixtureScenarioSeed';

describe('fixture demo reset', () => {
  let temporaryDirectory: string;
  let database: DatabaseSync;
  let storagePath: string;

  beforeEach(() => {
    temporaryDirectory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'care-circle-demo-reset-')
    );
    storagePath = path.join(temporaryDirectory, 'uploads');
    database = createDatabase(
      path.join(temporaryDirectory, 'care-circle.sqlite')
    );
  });

  afterEach(() => {
    database.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  function resetFixture(): void {
    resetDemoDatabase(database);
    seedFixtureScenarioData(database, storagePath);
  }

  function snapshot() {
    return {
      residents: database
        .prepare(
          `SELECT id, display_name, preferred_language
           FROM residents ORDER BY id`
        )
        .all(),
      assignments: database
        .prepare(
          `SELECT actor_id, resident_id
           FROM resident_assignments ORDER BY actor_id, resident_id`
        )
        .all(),
      captures: database
        .prepare(
          `SELECT id, resident_id, original_filename
           FROM documents ORDER BY id`
        )
        .all(),
      drafts: database
        .prepare(
          `SELECT id, resident_id, extraction_confidence
           FROM document_drafts ORDER BY id`
        )
        .all(),
      signals: database
        .prepare(
          `SELECT id, resident_id, type, status
           FROM reconciliation_flags ORDER BY id`
        )
        .all(),
      conferences: database
        .prepare(
          `SELECT id, resident_id, status
           FROM conferences ORDER BY id`
        )
        .all(),
      actions: database
        .prepare(
          `SELECT id, conference_id, status, due_date_as_written
           FROM action_items ORDER BY id`
        )
        .all(),
    };
  }

  it('restores the same complete offline scenario after arbitrary demo changes', () => {
    resetFixture();
    const first = snapshot();

    expect(first.residents).toHaveLength(4);
    expect(first.assignments).toHaveLength(28);
    expect(first.captures).toHaveLength(7);
    expect(first.drafts).toEqual([
      {
        id: 'demo-d-uncertain-medication',
        resident_id: 'resident-d-uncertainty',
        extraction_confidence: 'uncertain',
      },
    ]);
    expect(first.signals).toEqual([
      {
        id: 'demo-flag-a-dose',
        resident_id: 'resident-a-medication',
        type: 'different_dose',
        status: 'open',
      },
      {
        id: 'demo-flag-a-interaction',
        resident_id: 'resident-a-medication',
        type: 'possible_interaction',
        status: 'open',
      },
      {
        id: 'demo-flag-c-follow-up',
        resident_id: 'resident-c-follow-up',
        type: 'weight_loss_without_follow_up',
        status: 'open',
      },
    ]);
    expect(first.conferences).toEqual([
      {
        id: 'demo-conference-c-previous',
        resident_id: 'resident-c-follow-up',
        status: 'confirmed',
      },
    ]);
    expect(first.actions).toEqual([
      {
        id: 'demo-action-c-review-weight',
        conference_id: 'demo-conference-c-previous',
        status: 'open',
        due_date_as_written: '4 August 2026',
      },
    ]);
    expect(
      fs.existsSync(
        path.join(
          storagePath,
          'confirmed',
          'demo-b-discharge',
          'clean-discharge.docx'
        )
      )
    ).toBe(true);

    database
      .prepare(
        `UPDATE action_items
         SET status = 'completed'
         WHERE id = 'demo-action-c-review-weight'`
      )
      .run();
    database
      .prepare(`DELETE FROM documents WHERE id = 'demo-a-ibuprofen'`)
      .run();
    fs.writeFileSync(path.join(storagePath, 'unwanted-demo-file.txt'), 'changed');

    resetFixture();
    resetFixture();

    expect(snapshot()).toEqual(first);
    expect(
      fs.existsSync(path.join(storagePath, 'unwanted-demo-file.txt'))
    ).toBe(false);
  });

  it('refuses broad storage paths before deleting or inserting anything', () => {
    expect(() =>
      seedFixtureScenarioData(database, path.parse(storagePath).root)
    ).toThrow(/Refusing to reset unsafe demo storage path/);
    expect(
      database.prepare('SELECT COUNT(*) AS count FROM documents').get()
    ).toEqual({ count: 0 });
  });
});
