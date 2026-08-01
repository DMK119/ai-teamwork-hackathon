import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AppConfig } from '../config';
import {
  mistralClinicalAnswerGenerator,
  parseModelClinicalAnswer,
} from '../services/clinicalAgent';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Mistral clinical answer parsing', () => {
  it('accepts the strict structured response', () => {
    expect(
      parseModelClinicalAnswer(
        JSON.stringify({
          summary: 'The record contains one blood-pressure result.',
          recordFindings: ['31 July 2026 09:15: blood pressure was 128/76 mmHg.'],
          generalInformation: [],
          table: null,
          chart: null,
          citationSourceIds: ['document:agent-document'],
          insufficientData: false,
          followUpPrompts: ['Show the source record.'],
        })
      )
    ).toMatchObject({
      chart: null,
      citationSourceIds: ['document:agent-document'],
      insufficientData: false,
    });
  });

  it('recovers harmless legacy formatting drift without creating clinical content', () => {
    const answer = parseModelClinicalAnswer(`\`\`\`json
      {
        "answer": "The retrieved record contains a result.",
        "record_findings": "31 July 2026: result recorded.",
        "general_information": [],
        "table": {
          "title": "Results",
          "columns": ["Date", "Value"],
          "rows": [["31 July 2026", 128]]
        },
        "citations": [{"source_id": "observation:result-1"}],
        "insufficient_data": false,
        "follow_up_prompts": ["Show the source."]
      }
    \`\`\``);

    expect(answer).toEqual({
      summary: 'The retrieved record contains a result.',
      recordFindings: ['31 July 2026: result recorded.'],
      generalInformation: [],
      table: {
        title: 'Results',
        columns: ['Date', 'Value'],
        rows: [['31 July 2026', '128']],
      },
      chart: null,
      citationSourceIds: ['observation:result-1'],
      insufficientData: false,
      followUpPrompts: ['Show the source.'],
    });
  });

  it('drops a malformed optional chart instead of rejecting the whole grounded answer', () => {
    const answer = parseModelClinicalAnswer(
      JSON.stringify({
        summary: 'A grounded answer.',
        recordFindings: [],
        generalInformation: [],
        table: null,
        chart: { title: 'Trend', summary: 'No numeric points.', points: [] },
        citationSourceIds: [],
        insufficientData: true,
        followUpPrompts: [],
      })
    );

    expect(answer.chart).toBeNull();
  });

  it('still rejects a response with no usable summary', () => {
    expect(() => parseModelClinicalAnswer('{"recordFindings":[]}')).toThrow();
  });

  it('requests a strict Mistral JSON schema rather than an unconstrained JSON object', async () => {
    vi.spyOn(axios, 'post').mockResolvedValueOnce({
      data: {
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: 'The available record is insufficient.',
                recordFindings: [],
                generalInformation: [],
                table: null,
                chart: null,
                citationSourceIds: [],
                insufficientData: true,
                followUpPrompts: [],
              }),
            },
          },
        ],
      },
    });
    const config: AppConfig = {
      port: 4000,
      databasePath: ':memory:',
      storagePath: '/tmp/care-circle-test',
      fixtureMode: false,
      mistralApiKey: 'test-key',
      models: {
        ocr: 'mistral-ocr-latest',
        vision: 'mistral-small-latest',
        text: 'mistral-small-latest',
        audio: 'voxtral-mini-latest',
        reconciliation: 'mistral-medium-latest',
      },
    };

    await mistralClinicalAnswerGenerator(
      {
        audience: 'resident',
        residentName: 'Test Resident',
        question: 'What is in my record?',
        history: [],
        sources: [],
        urgent: false,
      },
      config
    );

    expect(vi.mocked(axios.post).mock.calls[0]?.[1]).toMatchObject({
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'care_circle_clinical_answer',
          strict: true,
          schema: {
            additionalProperties: false,
            required: expect.arrayContaining(['summary', 'chart', 'citationSourceIds']),
          },
        },
      },
    });
  });
});
