import { describe, expect, it } from 'vitest';

import {
  ApiErrorSchema,
  ClaimSetSchema,
  DocumentTypeSchema,
  InteractionRuleSchema,
  ReconciliationFlagSchema,
  ReconciliationFlagStatusSchema,
  UncertainSpanSchema,
} from '../contracts';

describe('Care Circle public contracts', () => {
  it('accepts only supported document types and reconciliation statuses', () => {
    expect(DocumentTypeSchema.parse('pill_bottle_label')).toBe('pill_bottle_label');
    expect(ReconciliationFlagStatusSchema.parse('reviewed')).toBe('reviewed');
    expect(() => DocumentTypeSchema.parse('voice_note')).toThrow();
    expect(() => ReconciliationFlagStatusSchema.parse('clinically_verified')).toThrow();
  });

  it('requires source-aware claims and rejects unknown fields', () => {
    const claims = ClaimSetSchema.parse({
      medications: [
        {
          id: 'claim-med-1',
          nameAsWritten: 'Metoprolol',
          normalizedName: 'metoprolol',
          doseAsWritten: '25 mg',
          routeAsWritten: 'oral',
          frequencyAsWritten: 'once each morning',
          timingAsWritten: 'morning',
          foodInstructionAsWritten: null,
          status: 'continue',
          indicationAsWritten: null,
          prescriberAsWritten: 'Demo GP',
          confidence: 'high',
          sourcePage: 0,
          sourceBlockIds: ['block-1'],
        },
      ],
      instructions: [],
      labResults: [],
    });

    expect(claims.medications[0].doseAsWritten).toBe('25 mg');
    expect(() =>
      ClaimSetSchema.parse({
        ...claims,
        medications: [{ ...claims.medications[0], generatedAdvice: 'Change the dose' }],
      })
    ).toThrow();
  });

  it('tracks unresolved OCR uncertainty explicitly', () => {
    const span = UncertainSpanSchema.parse({
      fieldPath: 'medications.0.doseAsWritten',
      textAsRead: '2? mg',
      reason: 'One digit has low OCR confidence.',
      sourcePage: 0,
      sourceBlockIds: ['block-dose'],
      resolved: false,
    });
    expect(span.resolved).toBe(false);
  });

  it('uses the stable API error envelope', () => {
    expect(
      ApiErrorSchema.parse({
        error: {
          code: 'RESIDENT_NOT_FOUND',
          message: 'Resident not found.',
          retryable: false,
        },
      })
    ).toEqual({
      error: {
        code: 'RESIDENT_NOT_FOUND',
        message: 'Resident not found.',
        retryable: false,
      },
    });
  });

  it('requires source provenance on interaction-backed reconciliation flags', () => {
    const interactionRule = InteractionRuleSchema.parse({
      id: 'rule-apixaban-ibuprofen',
      medicineA: 'apixaban',
      medicineB: 'ibuprofen',
      explanation: 'The source describes a possible interaction.',
      sourceTitle: 'Synthetic authoritative source',
      sourceUrl: 'https://example.test/source',
      sourceVersion: 'version 1',
      reviewedAt: '2026-07-31',
    });
    const flag = ReconciliationFlagSchema.parse({
      id: 'flag-1',
      runId: 'run-1',
      residentId: 'resident-a-medication',
      type: 'possible_interaction',
      reviewPriority: 'high',
      headline: 'Possible interaction to confirm',
      explanation: 'Two confirmed records match the supplied interaction rule.',
      questionToAsk: 'Can a pharmacist confirm whether these medicines may interact?',
      documentIds: ['document-1', 'document-2'],
      claimIds: ['claim-1', 'claim-2'],
      evidence: [
        {
          documentId: 'document-1',
          claimId: 'claim-1',
          discipline: 'general_practice',
          originalWording: 'Apixaban 5 mg',
          sourcePage: 0,
          sourceBlockIds: ['block-1'],
        },
        {
          documentId: 'document-2',
          claimId: 'claim-2',
          discipline: 'pharmacy',
          originalWording: 'Ibuprofen 200 mg',
          sourcePage: 0,
          sourceBlockIds: ['block-2'],
        },
      ],
      interactionRuleId: interactionRule.id,
      interactionRule,
      status: 'open',
      createdAt: '2026-07-31T10:00:00.000Z',
      updatedAt: '2026-07-31T10:00:00.000Z',
    });
    expect(flag.interactionRule?.sourceVersion).toBe('version 1');
    expect(() => ReconciliationFlagSchema.parse({ ...flag, claimIds: [] })).toThrow();
  });
});
