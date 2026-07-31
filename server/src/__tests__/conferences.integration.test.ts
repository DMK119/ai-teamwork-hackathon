import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../app';
import type { AppConfig } from '../config';
import type {
  Conference,
  DocumentDraft,
  ObservationCategory,
} from '../contracts';
import { createDatabase } from '../db';
import { fixturePath } from '../services/fixtureDocuments';

const FIXED_NOW = new Date('2026-07-31T10:00:00.000Z');
const RESIDENT_ID = 'resident-c-follow-up';
const COORDINATOR = 'specialist-coordinator-demo';

describe('care-conference outcomes and action logging', () => {
  let temporaryDirectory: string;
  let database: DatabaseSync;
  let config: AppConfig;

  beforeEach(() => {
    temporaryDirectory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'care-circle-conference-')
    );
    config = {
      port: 0,
      databasePath: path.join(temporaryDirectory, 'care-circle.sqlite'),
      storagePath: path.join(temporaryDirectory, 'uploads'),
      fixtureMode: true,
      models: {
        ocr: 'mistral-ocr-latest',
        vision: 'pixtral-large-latest',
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

  function app() {
    return createApp({
      database,
      config,
      now: () => new Date(FIXED_NOW),
    });
  }

  async function confirmTypedCapture(
    actorId: string,
    text: string,
    category: ObservationCategory
  ) {
    const ingested = await request(app())
      .post('/api/captures/ingest')
      .set('X-Demo-Actor-Id', actorId)
      .field('residentId', RESIDENT_ID)
      .field('captureKind', 'typed')
      .field('captureContext', 'typed_observation')
      .field('typedText', text)
      .field('documentType', 'other')
      .field('providerAsWritten', 'Banksia facility')
      .field('specialtyAsWritten', '')
      .field('documentDateAsWritten', '1 July 2026')
      .expect(201);
    const draft = ingested.body.draft as DocumentDraft;
    await request(app())
      .post(`/api/captures/drafts/${draft.id}/confirm`)
      .set('X-Demo-Actor-Id', actorId)
      .send({
        correctedRawText: draft.rawText,
        metadata: {
          documentType: draft.documentType,
          providerAsWritten: draft.providerAsWritten,
          specialtyAsWritten: draft.specialtyAsWritten,
          documentDateAsWritten: draft.documentDateAsWritten,
        },
        claims: draft.proposedClaims,
        observations: draft.proposedObservations.map((observation) => ({
          ...observation,
          category,
        })),
        resolvedUncertainties: [],
      })
      .expect(201);
  }

  async function startConference(
    briefingPackId: string | null = null
  ): Promise<Conference> {
    const response = await request(app())
      .post(`/api/residents/${RESIDENT_ID}/conferences`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .send({ briefingPackId })
      .expect(201);
    return response.body.conference as Conference;
  }

  async function processTypedConference(conferenceId: string) {
    const notes = [
      'Decision: Weight-loss follow-up was discussed with the care team.',
      'Action: Review the weight chart with the GP. | Responsible discipline: dietetics | Responsible person: Mei Wong | Due: 4 August 2026 | Due ISO: 2026-08-04',
      'Source: Weight loss without a later RN or GP follow-up',
    ].join('\n');
    const response = await request(app())
      .post(`/api/conferences/${conferenceId}/process-notes`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .field('noteKind', 'typed')
      .field('typedNotes', notes)
      .expect(200);
    return response.body.conference as Conference;
  }

  it('keeps proposals unconfirmed, then atomically logs decisions, actions, and audit history', async () => {
    await confirmTypedCapture(
      'specialist-dietitian-demo',
      'Unplanned weight loss of 3.2 kg since the last care conference.',
      'nutrition_weight'
    );
    await request(app())
      .post(`/api/residents/${RESIDENT_ID}/reconcile`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .expect(201);
    const initialPack = await request(app())
      .post(`/api/residents/${RESIDENT_ID}/briefing-packs`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .expect(201);
    const conference = await startConference(initialPack.body.briefingPack.id);
    const processed = await processTypedConference(conference.id);

    expect(processed).toMatchObject({
      status: 'processed',
      briefingPackId: initialPack.body.briefingPack.id,
      proposedDecisions: [
        expect.objectContaining({
          decisionAsWritten:
            'Weight-loss follow-up was discussed with the care team.',
        }),
      ],
      proposedActionItems: [
        expect.objectContaining({
          actionAsWritten: 'Review the weight chart with the GP.',
          responsibleDiscipline: 'dietetics',
          responsiblePersonAsWritten: 'Mei Wong',
          dueDateAsWritten: '4 August 2026',
          dueDateIso: '2026-08-04',
        }),
      ],
      decisions: [],
      actionItems: [],
    });
    expect(
      database.prepare('SELECT COUNT(*) AS count FROM action_items').get()
    ).toEqual({ count: 0 });
    const hiddenFromCaregiver = await request(app())
      .get(`/api/conferences/${conference.id}`)
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .expect(403);
    expect(hiddenFromCaregiver.body.error.code).toBe(
      'CONFERENCE_NOT_CONFIRMED'
    );
    const caregiverList = await request(app())
      .get(`/api/residents/${RESIDENT_ID}/conferences`)
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .expect(200);
    expect(caregiverList.body.conferences).toEqual([]);

    const denied = await request(app())
      .post(`/api/conferences/${conference.id}/confirm-outcomes`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .send({
        correctedNotes: processed.rawNotes,
        decisions: processed.proposedDecisions,
        actionItems: processed.proposedActionItems,
        resolvedUncertainties: [],
      })
      .expect(403);
    expect(denied.body.error.code).toBe('COORDINATOR_REQUIRED');

    const confirmedResponse = await request(app())
      .post(`/api/conferences/${conference.id}/confirm-outcomes`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .send({
        correctedNotes: processed.rawNotes,
        decisions: processed.proposedDecisions,
        actionItems: processed.proposedActionItems,
        resolvedUncertainties: [],
      })
      .expect(201);
    const confirmed = confirmedResponse.body.conference as Conference;
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.decisions).toHaveLength(1);
    expect(confirmed.actionItems).toEqual([
      expect.objectContaining({
        status: 'open',
        history: [
          expect.objectContaining({
            fromStatus: null,
            toStatus: 'open',
            actorDisplayName: 'Grace Evans',
          }),
        ],
      }),
    ]);

    const caseFile = await request(app())
      .get(`/api/residents/${RESIDENT_ID}/case-file`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .expect(200);
    expect(caseFile.body.caseFile.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sourceType: 'conference',
          conferenceId: conference.id,
          entryType: 'conference_decision',
          originalWording:
            'Weight-loss follow-up was discussed with the care team.',
        }),
        expect.objectContaining({
          sourceType: 'conference',
          conferenceId: conference.id,
          entryType: 'action_item',
          originalWording: 'Review the weight chart with the GP.',
          observedDateAsWritten: '4 August 2026',
          actionItemStatus: 'open',
        }),
      ])
    );

    const nextPack = await request(app())
      .post(`/api/residents/${RESIDENT_ID}/briefing-packs`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .expect(201);
    expect(nextPack.body.briefingPack.snapshot.previousConferenceDecisions).toEqual([
      expect.objectContaining({
        text: 'Weight-loss follow-up was discussed with the care team.',
        citations: [
          expect.objectContaining({
            sourceType: 'conference',
            conferenceId: conference.id,
          }),
        ],
      }),
    ]);
    expect(nextPack.body.briefingPack.snapshot.unfinishedConferenceActions).toEqual([
      expect.objectContaining({
        text: expect.stringContaining('4 August 2026'),
      }),
    ]);

    const actionId = confirmed.actionItems[0].id;
    const wrongDiscipline = await request(app())
      .patch(`/api/action-items/${actionId}`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .send({ status: 'acknowledged' })
      .expect(403);
    expect(wrongDiscipline.body.error.code).toBe('ACTION_OWNER_REQUIRED');
    const acknowledged = await request(app())
      .patch(`/api/action-items/${actionId}`)
      .set('X-Demo-Actor-Id', 'specialist-dietitian-demo')
      .send({ status: 'acknowledged' })
      .expect(200);
    expect(acknowledged.body.actionItem.history).toHaveLength(2);
    const completed = await request(app())
      .patch(`/api/action-items/${actionId}`)
      .set('X-Demo-Actor-Id', 'specialist-dietitian-demo')
      .send({ status: 'completed' })
      .expect(200);
    expect(completed.body.actionItem).toMatchObject({
      status: 'completed',
      dueDateAsWritten: '4 August 2026',
      dueDateIso: '2026-08-04',
    });
    expect(completed.body.actionItem.history.map(
      (event: { toStatus: string }) => event.toStatus
    )).toEqual(['open', 'acknowledged', 'completed']);

    const completedPack = await request(app())
      .post(`/api/residents/${RESIDENT_ID}/briefing-packs`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .expect(201);
    expect(
      completedPack.body.briefingPack.snapshot.unfinishedConferenceActions
    ).toEqual([]);
    const activity = await request(app())
      .get(`/api/residents/${RESIDENT_ID}/activity`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .expect(200);
    expect(activity.body.activity.map((event: { action: string }) => event.action))
      .toEqual(
        expect.arrayContaining([
          'conference_started',
          'conference_notes_processed',
          'conference_outcomes_confirmed',
          'action_item_status_changed',
        ])
      );
  });

  it('blocks low-confidence Voxtral fixture wording until the coordinator corrects it', async () => {
    const conference = await startConference();
    const processedResponse = await request(app())
      .post(`/api/conferences/${conference.id}/process-notes`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .field('noteKind', 'voice')
      .field('mediaDurationSeconds', '1')
      .attach('file', fixturePath('uncertain-hydration-memo.wav'))
      .expect(200);
    const processed = processedResponse.body.conference as Conference;
    expect(processed).toMatchObject({
      status: 'processed',
      noteKind: 'voice',
      rawNotes: 'Resident ate half lunch and drank 20? mL water.',
      uncertainSpans: [
        expect.objectContaining({
          fieldPath: 'rawNotes',
          resolved: false,
        }),
      ],
    });

    await request(app())
      .post(`/api/conferences/${conference.id}/confirm-outcomes`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .send({
        correctedNotes: processed.rawNotes,
        decisions: processed.proposedDecisions,
        actionItems: [],
        resolvedUncertainties: [],
      })
      .expect(422);

    const correctedNotes =
      'Resident ate half lunch and drank 200 mL water.';
    const correctedDecisions = processed.proposedDecisions.map((decision) => ({
      ...decision,
      decisionAsWritten: correctedNotes,
    }));
    const confirmed = await request(app())
      .post(`/api/conferences/${conference.id}/confirm-outcomes`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .send({
        correctedNotes,
        decisions: correctedDecisions,
        actionItems: [],
        resolvedUncertainties: [
          { fieldPath: 'rawNotes', correctedValue: correctedNotes },
        ],
      })
      .expect(201);
    expect(confirmed.body.conference).toMatchObject({
      status: 'confirmed',
      correctedNotes,
      uncertainSpans: [
        expect.objectContaining({ fieldPath: 'rawNotes', resolved: true }),
      ],
      decisions: [
        expect.objectContaining({ decisionAsWritten: correctedNotes }),
      ],
    });
    expect(JSON.stringify(confirmed.body.conference.decisions)).not.toContain(
      '20?'
    );
  });

  it('prevents non-coordinators and mismatched briefing packs from starting a conference', async () => {
    const denied = await request(app())
      .post(`/api/residents/${RESIDENT_ID}/conferences`)
      .set('X-Demo-Actor-Id', 'specialist-rn-demo')
      .send({})
      .expect(403);
    expect(denied.body.error.code).toBe('COORDINATOR_REQUIRED');

    await confirmTypedCapture(
      'specialist-rn-demo',
      'Resident joined the morning activity group.',
      'symptoms_general'
    );
    await request(app())
      .post(`/api/residents/${RESIDENT_ID}/reconcile`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .expect(201);
    const residentCPack = await request(app())
      .post(`/api/residents/${RESIDENT_ID}/briefing-packs`)
      .set('X-Demo-Actor-Id', COORDINATOR)
      .expect(201);
    const mismatch = await request(app())
      .post('/api/residents/resident-a-medication/conferences')
      .set('X-Demo-Actor-Id', COORDINATOR)
      .send({ briefingPackId: residentCPack.body.briefingPack.id })
      .expect(422);
    expect(mismatch.body.error.code).toBe(
      'BRIEFING_PACK_RESIDENT_MISMATCH'
    );
  });
});
