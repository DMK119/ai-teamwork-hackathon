import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../app';
import type { AppConfig } from '../config';
import { createDatabase } from '../db';
import type { ClinicalAnswerGenerator } from '../services/clinicalAgent';

const NOW = new Date('2026-08-01T03:00:00.000Z');

describe('role-specific grounded clinical agents and resident management', () => {
  let database: DatabaseSync;
  let temporaryDirectory: string;
  let config: AppConfig;

  beforeEach(() => {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'care-circle-agent-'));
    config = {
      port: 0,
      databasePath: path.join(temporaryDirectory, 'care.sqlite'),
      storagePath: path.join(temporaryDirectory, 'uploads'),
      fixtureMode: false,
      models: {
        ocr: 'mistral-ocr-latest',
        vision: 'mistral-small-latest',
        text: 'mistral-small-latest',
        audio: 'voxtral-mini-latest',
        reconciliation: 'mistral-medium-latest',
      },
    };
    database = createDatabase(config.databasePath);
    database
      .prepare(
        `INSERT INTO documents (
          id, resident_id, created_by_actor_id, confirmed_by_actor_id, discipline,
          capture_kind, capture_context, media_duration_seconds, transcript_segments_json,
          document_type, provider_as_written, specialty_as_written, document_date_as_written,
          original_filename, mime_type, source_file_url, raw_text, extraction_confidence,
          provenance_json, revision, confirmed_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'agent-document',
        'resident-a-medication',
        'specialist-rn-demo',
        'specialist-rn-demo',
        'registered_nurse',
        'typed',
        'typed_observation',
        null,
        '[]',
        'other',
        'Banksia facility',
        'Registered nursing',
        '31 July 2026 09:15',
        'nursing-progress-note.txt',
        'text/plain',
        '/uploads/nursing-progress-note.txt',
        'Blood pressure was 128/76 mmHg. Apixaban 5 mg twice daily is recorded.',
        'high',
        '[]',
        1,
        '2026-07-31T09:20:00.000Z',
        '2026-07-31T09:15:00.000Z',
        '2026-07-31T09:20:00.000Z'
      );
    database
      .prepare(
        `INSERT INTO medication_claims (
          id, document_id, name_as_written, normalized_name, dose_as_written,
          route_as_written, frequency_as_written, timing_as_written,
          food_instruction_as_written, status, indication_as_written,
          prescriber_as_written, confidence, source_page, source_block_ids_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'agent-medication',
        'agent-document',
        'Apixaban',
        'apixaban',
        '5 mg',
        'oral',
        'twice daily',
        null,
        null,
        'continue',
        'Atrial fibrillation',
        'Dr Priya Nair',
        'high',
        0,
        '["block-1"]'
      );
  });

  afterEach(() => {
    database.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  it('adds and removes an assigned resident while protecting the patient’s own record', async () => {
    const app = createApp({ database, config, now: () => new Date(NOW) });
    const created = await request(app)
      .post('/api/residents')
      .set('X-Demo-Actor-Id', 'self-demo')
      .send({
        displayName: 'Joan Lewis',
        description: 'Family member receiving home care.',
        preferredLanguage: 'en',
        roomLabel: 'Home care',
        nextConferenceAt: null,
        relationshipLabel: 'Family member',
      })
      .expect(201);
    expect(created.body.resident).toMatchObject({
      displayName: 'Joan Lewis',
      relationshipLabel: 'Family member',
    });

    await request(app)
      .delete(`/api/residents/${created.body.resident.id}`)
      .set('X-Demo-Actor-Id', 'self-demo')
      .expect(204);
    await request(app)
      .get(`/api/residents/${created.body.resident.id}`)
      .set('X-Demo-Actor-Id', 'self-demo')
      .expect(403);

    const protectedResponse = await request(app)
      .delete('/api/residents/resident-a-medication')
      .set('X-Demo-Actor-Id', 'self-demo')
      .expect(403);
    expect(protectedResponse.body.error.code).toBe('SELF_RECORD_REQUIRED');
  });

  it('retrieves timestamped records, keeps follow-up context, and isolates conversations', async () => {
    const generator = vi.fn<ClinicalAnswerGenerator>(async (input) => ({
      summary: `Grounded answer for ${input.audience}`,
      recordFindings: [`31 July 2026 09:15: ${input.sources[0]?.text}`],
      generalInformation: ['General information is separate from the resident record.'],
      table: {
        title: 'Record values',
        columns: ['Date', 'Value'],
        rows: [['31 July 2026 09:15', '128/76 mmHg']],
      },
      chart: {
        title: 'Blood pressure trend',
        summary: 'One recorded value is available, so a trend cannot be determined.',
        points: [
          {
            label: '31 July 2026 09:15',
            value: 128,
            unit: 'mmHg',
            series: 'Systolic',
          },
        ],
      },
      citationSourceIds: [input.sources[0]!.sourceId],
      insufficientData: false,
      followUpPrompts: ['Show the source.'],
    }));
    const app = createApp({
      database,
      config,
      now: () => new Date(NOW),
      clinicalAnswerGenerator: generator,
    });
    const created = await request(app)
      .post('/api/residents/resident-a-medication/conversations')
      .set('X-Demo-Actor-Id', 'self-demo')
      .send({})
      .expect(201);
    const conversationId = created.body.conversation.id;

    const first = await request(app)
      .post(`/api/conversations/${conversationId}/messages`)
      .set('X-Demo-Actor-Id', 'self-demo')
      .send({ question: 'What does my record say about apixaban and blood pressure?' })
      .expect(201);
    expect(generator.mock.calls[0][0]).toMatchObject({ audience: 'resident' });
    expect(generator.mock.calls[0][0].sources.some((source) => source.recordedAt.includes('31 July 2026'))).toBe(true);
    const firstAnswer = first.body.conversation.messages[1].answer;
    expect(firstAnswer.citations[0]).toMatchObject({
      documentId: 'agent-document',
      recordedAt: expect.any(String),
    });
    expect(firstAnswer.recordFindings[0]).toContain('31 July 2026');
    expect(firstAnswer.generalInformation).toHaveLength(1);

    const followUp = await request(app)
      .post(`/api/conversations/${conversationId}/messages`)
      .set('X-Demo-Actor-Id', 'self-demo')
      .send({ question: 'What if I have chest pain and difficulty breathing?' })
      .expect(201);
    expect(generator.mock.calls[1][0].history).toHaveLength(2);
    expect(followUp.body.conversation.messages[3].answer).toMatchObject({
      urgent: true,
      urgentMessage: expect.stringContaining('emergency'),
    });

    const denied = await request(app)
      .get(`/api/conversations/${conversationId}`)
      .set('X-Demo-Actor-Id', 'caregiver-demo')
      .expect(403);
    expect(denied.body.error.code).toBe('CLINICAL_CONVERSATION_ACCESS_DENIED');
  });

  it('selects family and clinical detail levels from the authorised relationship', async () => {
    const audiences: string[] = [];
    const generator: ClinicalAnswerGenerator = async (input) => {
      audiences.push(input.audience);
      return {
        summary: 'Grounded role-specific answer.',
        recordFindings: [],
        generalInformation: [],
        table: null,
        chart: null,
        citationSourceIds: [],
        insufficientData: true,
        followUpPrompts: [],
      };
    };
    const app = createApp({ database, config, clinicalAnswerGenerator: generator });
    for (const [actorId, residentId] of [
      ['self-demo', 'resident-b-translation'],
      ['caregiver-demo', 'resident-b-translation'],
      ['specialist-rn-demo', 'resident-a-medication'],
    ] as const) {
      const conversation = await request(app)
        .post(`/api/residents/${residentId}/conversations`)
        .set('X-Demo-Actor-Id', actorId)
        .send({})
        .expect(201);
      await request(app)
        .post(`/api/conversations/${conversation.body.conversation.id}/messages`)
        .set('X-Demo-Actor-Id', actorId)
        .send({ question: 'What is in the available record?' })
        .expect(201);
    }
    expect(audiences).toEqual(['family_caregiver', 'family_caregiver', 'clinical_staff']);
  });
});
