import { describe, expect, it } from 'vitest';

import type { AppConfig } from '../config';
import type { ConfirmedDocument, TranslationNarratives } from '../contracts';
import { fleschKincaidGrade } from '../lib/readability';
import {
  generateTranslation,
  type TranslationNarrativeGenerator,
} from '../services/translation';

const fixtureConfig: AppConfig = {
  port: 0,
  databasePath: ':memory:',
  storagePath: '/tmp/care-circle-translation-test',
  fixtureMode: true,
  models: {
    ocr: 'mistral-ocr-latest',
    vision: 'mistral-small-latest',
    text: 'mistral-small-latest',
    audio: 'voxtral-mini-latest',
    reconciliation: 'mistral-medium-latest',
  },
};

const document: ConfirmedDocument = {
  id: 'document-translation-test',
  residentId: 'resident-b-translation',
  createdByActorId: 'caregiver-demo',
  confirmedByActorId: 'caregiver-demo',
  discipline: null,
  captureKind: 'document',
  captureContext: 'care_document',
  mediaDurationSeconds: null,
  transcriptSegments: [],
  documentType: 'laboratory_result',
  providerAsWritten: 'Harbour Hospital',
  specialtyAsWritten: 'General medicine',
  documentDateAsWritten: '1 July 2026',
  originalFilename: 'synthetic-result.pdf',
  mimeType: 'application/pdf',
  sourceFileUrl: '/uploads/confirmed/document-translation-test/source.pdf',
  rawText: 'Synthetic source',
  extractionConfidence: 'high',
  provenance: [],
  revision: 1,
  confirmedAt: '2026-07-31T10:00:00.000Z',
  createdAt: '2026-07-31T10:00:00.000Z',
  updatedAt: '2026-07-31T10:00:00.000Z',
  claims: {
    medications: [
      {
        id: 'claim-medication',
        nameAsWritten: 'Metformin XR',
        normalizedName: 'metformin',
        doseAsWritten: '500 mg',
        routeAsWritten: 'oral',
        frequencyAsWritten: 'once daily',
        timingAsWritten: 'with breakfast',
        foodInstructionAsWritten: 'with breakfast',
        status: 'continue',
        indicationAsWritten: null,
        prescriberAsWritten: 'Harbour Hospital',
        confidence: 'high',
        sourcePage: 0,
        sourceBlockIds: ['block-medication'],
      },
    ],
    instructions: [
      {
        id: 'claim-instruction',
        instructionAsWritten: 'Book a blood test by 15 July 2026.',
        category: 'test',
        state: 'planned',
        dueDateAsWritten: '15 July 2026',
        dueDateIso: '2026-07-15',
        responsiblePartyAsWritten: 'Patient or caregiver',
        confidence: 'high',
        sourcePage: 0,
        sourceBlockIds: ['block-instruction'],
      },
    ],
    labResults: [
      {
        id: 'claim-lab',
        testNameAsWritten: 'HbA1c',
        valueAsWritten: '7.2',
        unitAsWritten: '%',
        referenceRangeAsWritten: '4.0–6.0',
        collectionDateAsWritten: '30 June 2026',
        confidence: 'high',
        sourcePage: 0,
        sourceBlockIds: ['block-lab'],
      },
    ],
  },
  observations: [
    {
      id: 'claim-observation',
      category: 'nutrition_weight',
      textAsWritten: 'Weight recorded as 63.4 kg on 29 July 2026.',
      valueAsWritten: '63.4',
      unitAsWritten: 'kg',
      observedDateAsWritten: '29 July 2026',
      confidence: 'high',
      sourcePage: 0,
      sourceBlockIds: ['block-observation'],
    },
  ],
};

function safeNarratives(): TranslationNarratives {
  return {
    medications: [
      {
        claimId: 'claim-medication',
        explanation:
          'These details explain what this document says about the medicine. Compare them with the original words shown here.',
      },
    ],
    instructions: [
      {
        claimId: 'claim-instruction',
        explanation:
          'These details explain the follow-up item in this document. Compare them with the original words shown here.',
      },
    ],
    labResults: [
      {
        claimId: 'claim-lab',
        explanation:
          'These details explain the test result listed in this document. They do not interpret what it means for your health.',
      },
    ],
    observations: [
      {
        claimId: 'claim-observation',
        explanation:
          'This record lists a weight observation. Compare it with the original words shown here.',
      },
    ],
  };
}

describe('claim-anchored translation', () => {
  it('calculates an English development readability signal', () => {
    expect(fleschKincaidGrade('The cat sat on the mat. This is a short sentence.')).toBeTypeOf(
      'number'
    );
    expect(fleschKincaidGrade('')).toBeNull();
  });

  it('preserves every protected string byte-for-byte in English and Simplified Chinese', async () => {
    const english = await generateTranslation({
      config: fixtureConfig,
      document,
      language: 'en',
    });
    const chinese = await generateTranslation({
      config: fixtureConfig,
      document,
      language: 'zh-CN',
    });

    for (const translation of [english, chinese]) {
      expect(translation.content.documentId).toBe(document.id);
      expect(translation.content.medications[0]).toMatchObject({
        claimId: 'claim-medication',
        nameAsWritten: 'Metformin XR',
        doseAsWritten: '500 mg',
      });
      expect(translation.content.instructions[0]).toMatchObject({
        claimId: 'claim-instruction',
        dueDateAsWritten: '15 July 2026',
        dueDateIso: '2026-07-15',
      });
      expect(translation.content.labResults[0]).toMatchObject({
        claimId: 'claim-lab',
        testNameAsWritten: 'HbA1c',
        valueAsWritten: '7.2',
        unitAsWritten: '%',
        referenceRangeAsWritten: '4.0–6.0',
        collectionDateAsWritten: '30 June 2026',
      });
      expect(translation.content.observations[0]).toMatchObject({
        claimId: 'claim-observation',
        originalWording: 'Weight recorded as 63.4 kg on 29 July 2026.',
        valueAsWritten: '63.4',
        unitAsWritten: 'kg',
        observedDateAsWritten: '29 July 2026',
      });
    }
    expect(english.readabilityGrade).toBeGreaterThanOrEqual(5.5);
    expect(english.readabilityGrade).toBeLessThanOrEqual(7.5);
    expect(chinese.readabilityGrade).toBeNull();
    expect(chinese.content.medications[0].explanation).toMatch(/[\u4e00-\u9fff]/);
    expect(chinese.content.medications[0].nameAsWritten).toBe('Metformin XR');
  });

  it('hides protected values from the model and retries one unsafe response', async () => {
    let calls = 0;
    const generator: TranslationNarrativeGenerator = async (input) => {
      calls += 1;
      const protectedJson = JSON.stringify(input.protectedSource);
      expect(protectedJson).not.toContain('Metformin XR');
      expect(protectedJson.toLowerCase()).not.toContain('metformin');
      expect(protectedJson).not.toContain('500 mg');
      expect(protectedJson).not.toContain('15 July 2026');
      expect(protectedJson).not.toContain('7.2');
      expect(protectedJson).not.toContain('63.4');
      expect(protectedJson).not.toContain('29 July 2026');
      if (calls === 1) {
        expect(input.validationFeedback).toBeUndefined();
        return {
          ...safeNarratives(),
          medications: [
            {
              claimId: 'claim-medication',
              explanation: 'You should stop taking this medicine.',
            },
          ],
        };
      }
      expect(input.validationFeedback).toContain('directive wording');
      return safeNarratives();
    };

    const result = await generateTranslation({
      config: { ...fixtureConfig, fixtureMode: false, mistralApiKey: 'synthetic-test-key' },
      document,
      language: 'en',
      generator,
    });
    expect(calls).toBe(2);
    expect(result.content.medications[0].explanation).not.toContain('should');
  });

  it('uses a deterministic safe template after two malformed responses', async () => {
    let calls = 0;
    const result = await generateTranslation({
      config: { ...fixtureConfig, fixtureMode: false, mistralApiKey: 'synthetic-test-key' },
      document,
      language: 'en',
      generator: async (input) => {
        calls += 1;
        if (calls === 2) expect(input.validationFeedback).toContain('did not reference');
        return { medications: [], instructions: [], labResults: [] };
      },
    });
    expect(calls).toBe(2);
    expect(result.model).toBe('safe-template-fallback-v1');
    expect(result.content.medications[0]?.explanation).toContain('document');
    expect(result.content.labResults[0]?.explanation).not.toMatch(/should|diagnos/i);
  });
});
