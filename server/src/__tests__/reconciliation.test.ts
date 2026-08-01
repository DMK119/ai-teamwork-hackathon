import { describe, expect, it } from 'vitest';

import type { AppConfig } from '../config';
import {
  InteractionRuleSchema,
  type CareInstructionClaim,
  type ConfirmedDocument,
  type Discipline,
  type InteractionRule,
  type MedicationClaim,
  type ObservationClaim,
} from '../contracts';
import { APIXABAN_IBUPROFEN_RULE } from '../db/seed';
import { MEDICINE_ALIAS_VERSION, normalizeMedicineName } from '../services/medicineAliases';
import {
  buildChecklistItems,
  detectReconciliationCandidates,
  reconcileDocuments,
  type ReconciliationExplanationGenerator,
} from '../services/reconciliation';

const EVALUATION_DATE = new Date('2026-07-31T10:00:00.000Z');

const fixtureConfig: AppConfig = {
  port: 0,
  databasePath: ':memory:',
  storagePath: '/tmp/care-circle-reconciliation-test',
  fixtureMode: true,
  models: {
    ocr: 'mistral-ocr-latest',
    vision: 'mistral-small-latest',
    text: 'mistral-small-latest',
    audio: 'voxtral-mini-latest',
    reconciliation: 'mistral-medium-latest',
  },
};

const interactionRule: InteractionRule = InteractionRuleSchema.parse(APIXABAN_IBUPROFEN_RULE);

function medication(
  id: string,
  nameAsWritten: string,
  overrides: Partial<MedicationClaim> = {}
): MedicationClaim {
  return {
    id,
    nameAsWritten,
    normalizedName: null,
    doseAsWritten: '10 mg',
    routeAsWritten: 'oral',
    frequencyAsWritten: 'once daily',
    timingAsWritten: null,
    foodInstructionAsWritten: null,
    status: 'continue',
    indicationAsWritten: null,
    prescriberAsWritten: 'Synthetic clinician',
    confidence: 'high',
    sourcePage: 0,
    sourceBlockIds: [`block-${id}`],
    ...overrides,
  };
}

function instruction(
  id: string,
  text: string,
  overrides: Partial<CareInstructionClaim> = {}
): CareInstructionClaim {
  return {
    id,
    instructionAsWritten: text,
    category: 'test',
    state: 'planned',
    dueDateAsWritten: '15 July 2026',
    dueDateIso: '2026-07-15',
    responsiblePartyAsWritten: 'Patient or caregiver',
    confidence: 'high',
    sourcePage: 0,
    sourceBlockIds: [`block-${id}`],
    ...overrides,
  };
}

function observation(
  id: string,
  textAsWritten: string,
  category: ObservationClaim['category']
): ObservationClaim {
  return {
    id,
    category,
    textAsWritten,
    valueAsWritten: null,
    unitAsWritten: null,
    observedDateAsWritten: null,
    confidence: 'high',
    sourcePage: 0,
    sourceBlockIds: [`block-${id}`],
  };
}

function document(
  id: string,
  documentDateAsWritten: string,
  medications: MedicationClaim[] = [],
  instructions: CareInstructionClaim[] = [],
  options: {
    discipline?: Discipline | null;
    observations?: ObservationClaim[];
  } = {}
): ConfirmedDocument {
  return {
    id,
    residentId: 'resident-test',
    createdByActorId: 'specialist-rn-demo',
    confirmedByActorId: 'specialist-rn-demo',
    discipline: options.discipline ?? 'registered_nurse',
    captureKind: 'document',
    captureContext: 'care_document',
    mediaDurationSeconds: null,
    transcriptSegments: [],
    documentType: 'after_visit_summary',
    providerAsWritten: `Provider ${id}`,
    specialtyAsWritten: 'General medicine',
    documentDateAsWritten,
    originalFilename: `${id}.pdf`,
    mimeType: 'application/pdf',
    sourceFileUrl: `/uploads/confirmed/${id}/source.pdf`,
    rawText: 'Synthetic test source',
    extractionConfidence: 'high',
    provenance: [],
    revision: 1,
    confirmedAt: '2026-07-31T10:00:00.000Z',
    createdAt: '2026-07-31T10:00:00.000Z',
    updatedAt: '2026-07-31T10:00:00.000Z',
    claims: { medications, instructions, labResults: [] },
    observations: options.observations ?? [],
  };
}

function detect(
  documents: ConfirmedDocument[],
  interactionRules: InteractionRule[] = []
) {
  return detectReconciliationCandidates({
    documents,
    interactionRules,
    evaluationDate: EVALUATION_DATE,
  });
}

describe('deterministic reconciliation rules', () => {
  it('uses a versioned alias map while preserving equivalent dose, frequency and food wording', () => {
    expect(MEDICINE_ALIAS_VERSION).toBe('care-circle-aliases-v1');
    expect(normalizeMedicineName('Eliquis®')).toBe('apixaban');
    expect(normalizeMedicineName('Nurofen')).toBe('ibuprofen');

    const candidates = detect([
      document('document-one', '1 July 2026', [
        medication('claim-one', 'Eliquis®', {
          doseAsWritten: '5mg',
          frequencyAsWritten: 'twice a day',
          timingAsWritten: 'breakfast',
        }),
      ]),
      document('document-two', '2 July 2026', [
        medication('claim-two', 'Apixaban', {
          doseAsWritten: '5 mg',
          frequencyAsWritten: 'bid',
          foodInstructionAsWritten: 'with breakfast',
        }),
      ]),
    ]);

    expect(candidates.map((candidate) => candidate.type)).toEqual(['possible_duplicate']);
    expect(candidates[0].claimIds).toEqual(['claim-one', 'claim-two']);
  });

  it('detects different dose, frequency, timing, medicine status and possible duplicates', () => {
    const first = document('document-one', '1 July 2026', [
      medication('dose-one', 'Metoprolol', { doseAsWritten: '25 mg' }),
      medication('frequency-one', 'Metformin', { frequencyAsWritten: 'once daily' }),
      medication('timing-one', 'Atorvastatin', { timingAsWritten: 'each morning' }),
      medication('status-one', 'Ramipril', { status: 'continue' }),
      medication('duplicate-one', 'Eliquis', { doseAsWritten: '5 mg' }),
    ]);
    const second = document('document-two', '2 July 2026', [
      medication('dose-two', 'Metoprolol', { doseAsWritten: '50 mg' }),
      medication('frequency-two', 'Metformin', { frequencyAsWritten: 'twice daily' }),
      medication('timing-two', 'Atorvastatin', { timingAsWritten: 'at night' }),
      medication('status-two', 'Ramipril', { status: 'stop' }),
      medication('duplicate-two', 'Apixaban', { doseAsWritten: '5 mg' }),
    ]);

    expect(detect([first, second]).map((candidate) => candidate.type).sort()).toEqual([
      'conflicting_timing',
      'different_dose',
      'different_frequency',
      'possible_duplicate',
      'start_stop_conflict',
    ]);
  });

  it('finds the apixaban and ibuprofen rule symmetrically with complete provenance', () => {
    const documents = [
      document('document-apixaban', '1 July 2026', [
        medication('claim-apixaban', 'Apixaban', { doseAsWritten: '5 mg' }),
      ]),
      document('document-ibuprofen', '2 July 2026', [
        medication('claim-ibuprofen', 'Ibuprofen', { doseAsWritten: '200 mg' }),
      ]),
    ];
    const reversedRule = { ...interactionRule, medicineA: 'ibuprofen', medicineB: 'apixaban' };
    const normal = detect(documents, [interactionRule]);
    const reversed = detect(documents, [reversedRule]);

    for (const candidates of [normal, reversed]) {
      expect(candidates).toHaveLength(1);
      expect(candidates[0]).toMatchObject({
        type: 'possible_interaction',
        interactionRuleId: interactionRule.id,
        documentIds: ['document-apixaban', 'document-ibuprofen'],
        claimIds: ['claim-apixaban', 'claim-ibuprofen'],
      });
    }
  });

  it('does not flag stopped interactions or conflicts found only inside one source', () => {
    const stoppedInteraction = detect(
      [
        document('document-apixaban', '1 July 2026', [
          medication('claim-apixaban', 'Apixaban', { doseAsWritten: '5 mg' }),
        ]),
        document('document-ibuprofen', '2 July 2026', [
          medication('claim-ibuprofen', 'Ibuprofen', {
            doseAsWritten: '200 mg',
            status: 'stop',
          }),
        ]),
      ],
      [interactionRule]
    );
    expect(stoppedInteraction).toEqual([]);

    const oneSource = document('document-one', '1 July 2026', [
      medication('claim-one', 'Metoprolol', { doseAsWritten: '25 mg' }),
      medication('claim-two', 'Metoprolol', { doseAsWritten: '50 mg' }),
    ]);
    expect(detect([oneSource])).toEqual([]);
  });

  it('flags a past-due follow-up only when it is absent from a later confirmed record', () => {
    const planned = document(
      'document-planned',
      '1 July 2026',
      [],
      [instruction('claim-follow-up', 'Blood test due 15 July 2026.')]
    );
    const later = document('document-later', '20 July 2026');
    const candidate = detect([planned, later])[0];

    expect(candidate).toMatchObject({
      type: 'missing_follow_up',
      documentIds: ['document-later', 'document-planned'],
      claimIds: ['claim-follow-up'],
    });
    expect(
      buildChecklistItems([planned, later], [
        { status: 'open', claimIds: candidate.claimIds },
      ])
    ).toEqual([]);
    expect(
      buildChecklistItems([planned, later], [
        { status: 'reviewed', claimIds: candidate.claimIds },
      ])
    ).toEqual([]);
    expect(
      buildChecklistItems([planned, later], [
        { status: 'dismissed', claimIds: candidate.claimIds },
      ])
    ).toEqual([]);

    const completed = document(
      'document-completed',
      '20 July 2026',
      [],
      [
        instruction('claim-completed', 'Blood test completed.', {
          state: 'completed',
          dueDateAsWritten: null,
          dueDateIso: null,
        }),
      ]
    );
    expect(detect([planned, completed])).toEqual([]);
    expect(detect([planned, document('document-before-due', '10 July 2026')])).toEqual([]);
  });

  it('flags dietitian-recorded weight loss only when later RN or GP follow-up is absent', () => {
    const weightLoss = document('weight-loss', '1 July 2026', [], [], {
      discipline: 'dietetics',
      observations: [
        observation(
          'weight-loss-claim',
          'Unplanned weight loss of 3.2 kg since the last review.',
          'nutrition_weight'
        ),
      ],
    });
    const unrelatedRn = document('unrelated-rn', '10 July 2026', [], [], {
      discipline: 'registered_nurse',
      observations: [
        observation('unrelated-rn-claim', 'Settled after breakfast.', 'symptoms_general'),
      ],
    });
    const candidate = detect([weightLoss, unrelatedRn]);
    expect(candidate).toEqual([
      expect.objectContaining({
        type: 'weight_loss_without_follow_up',
        documentIds: ['weight-loss'],
        claimIds: ['weight-loss-claim'],
        evidence: [
          expect.objectContaining({
            discipline: 'dietetics',
            originalWording: 'Unplanned weight loss of 3.2 kg since the last review.',
          }),
        ],
      }),
    ]);

    const gpFollowUp = document('gp-follow-up', '12 July 2026', [], [], {
      discipline: 'general_practice',
      observations: [
        observation(
          'gp-follow-up-claim',
          'Reviewed the recorded weight loss with the care team.',
          'nutrition_weight'
        ),
      ],
    });
    expect(detect([weightLoss, unrelatedRn, gpFollowUp])).toEqual([]);
  });

  it('flags a mobility concern only when a later physiotherapy response is absent', () => {
    const concern = document('mobility-concern', '1 July 2026', [], [], {
      discipline: 'registered_nurse',
      observations: [
        observation(
          'mobility-concern-claim',
          'Unsteady while walking to the dining room.',
          'mobility_falls'
        ),
      ],
    });
    expect(detect([concern])).toEqual([
      expect.objectContaining({
        type: 'mobility_without_physio_response',
        claimIds: ['mobility-concern-claim'],
      }),
    ]);

    const response = document('physio-response', '2 July 2026', [], [], {
      discipline: 'physiotherapy',
      observations: [
        observation(
          'physio-response-claim',
          'Mobility and balance reviewed.',
          'mobility_falls'
        ),
      ],
    });
    expect(detect([concern, response])).toEqual([]);
  });

  it('finds opposing dietary instructions across disciplines without same-discipline noise', () => {
    const restriction = document('fluid-restriction', '1 July 2026', [], [], {
      discipline: 'general_practice',
      observations: [
        observation(
          'fluid-restriction-claim',
          'Limit fluid intake to the amount recorded in the plan.',
          'care_instruction'
        ),
      ],
    });
    const encouragement = document('fluid-encouragement', '2 July 2026', [], [], {
      discipline: 'dietetics',
      observations: [
        observation(
          'fluid-encouragement-claim',
          'Encourage extra water with each meal.',
          'care_instruction'
        ),
      ],
    });
    expect(detect([restriction, encouragement])).toEqual([
      expect.objectContaining({
        type: 'conflicting_dietary_instruction',
        claimIds: ['fluid-encouragement-claim', 'fluid-restriction-claim'],
        evidence: [
          expect.objectContaining({ discipline: 'dietetics' }),
          expect.objectContaining({ discipline: 'general_practice' }),
        ],
      }),
    ]);
    expect(
      detect([
        restriction,
        { ...encouragement, discipline: 'general_practice' },
      ])
    ).toEqual([]);
  });

  it('flags assigned work only after time or later records, and clears it after acknowledgement', () => {
    const assigned = document(
      'assigned-action',
      '1 July 2026',
      [],
      [
        instruction('assigned-action-claim', 'Physio to review transfers.', {
          category: 'referral',
          dueDateAsWritten: null,
          dueDateIso: null,
          responsiblePartyAsWritten: 'Physiotherapy',
        }),
      ]
    );
    expect(detect([assigned])).toEqual([]);
    const laterRn = document('later-rn', '2 July 2026');
    expect(detect([assigned, laterRn])).toEqual([
      expect.objectContaining({
        type: 'unacknowledged_action',
        claimIds: ['assigned-action-claim'],
        context: expect.objectContaining({ responsibleDiscipline: 'physiotherapy' }),
      }),
    ]);

    const acknowledged = document('physio-ack', '3 July 2026', [], [], {
      discipline: 'physiotherapy',
      observations: [
        observation(
          'physio-ack-claim',
          'Acknowledged and reviewed the transfer request.',
          'mobility_falls'
        ),
      ],
    });
    expect(detect([assigned, laterRn, acknowledged])).toEqual([]);
  });

  it('builds checklist items only from confirmed planned instructions without open conflicts', () => {
    const planned = instruction('claim-planned', 'Book a GP appointment by 5 August 2026.', {
      category: 'appointment',
      dueDateAsWritten: '5 August 2026',
      dueDateIso: '2026-08-05',
    });
    const completed = instruction('claim-completed', 'Blood test completed.', {
      state: 'completed',
      dueDateAsWritten: null,
      dueDateIso: null,
    });
    const source = document('document-actions', '1 July 2026', [], [planned, completed]);

    expect(buildChecklistItems([source], [])).toEqual([
      expect.objectContaining({
        id: 'checklist:claim-planned',
        claimId: 'claim-planned',
        documentId: 'document-actions',
        text: planned.instructionAsWritten,
      }),
    ]);
    expect(
      buildChecklistItems([source], [{ status: 'open', claimIds: ['claim-planned'] }])
    ).toEqual([]);
  });
});

describe('safe reconciliation explanations', () => {
  const conflictingDocuments = [
    document('document-one', '1 July 2026', [
      medication('claim-one', 'Metoprolol', { doseAsWritten: '25 mg' }),
    ]),
    document('document-two', '2 July 2026', [
      medication('claim-two', 'Metoprolol', { doseAsWritten: '50 mg' }),
    ]),
  ];

  it('uses deterministic fixture explanations without medicine directions', async () => {
    const comprehensiveDocuments = [
      document(
        'document-comprehensive-one',
        '1 July 2026',
        [
          medication('dose-one', 'Metoprolol', { doseAsWritten: '25 mg' }),
          medication('frequency-one', 'Metformin', { frequencyAsWritten: 'once daily' }),
          medication('timing-one', 'Atorvastatin', { timingAsWritten: 'each morning' }),
          medication('status-one', 'Ramipril', { status: 'continue' }),
          medication('duplicate-one', 'Eliquis', { doseAsWritten: '5 mg' }),
          medication('interaction-one', 'Ibuprofen', { doseAsWritten: '200 mg' }),
        ],
        [instruction('follow-up-one', 'Blood test due 15 July 2026.')]
      ),
      document('document-comprehensive-two', '20 July 2026', [
        medication('dose-two', 'Metoprolol', { doseAsWritten: '50 mg' }),
        medication('frequency-two', 'Metformin', { frequencyAsWritten: 'twice daily' }),
        medication('timing-two', 'Atorvastatin', { timingAsWritten: 'at night' }),
        medication('status-two', 'Ramipril', { status: 'stop' }),
        medication('duplicate-two', 'Apixaban', { doseAsWritten: '5 mg' }),
      ]),
    ];
    const result = await reconcileDocuments({
      config: fixtureConfig,
      documents: comprehensiveDocuments,
      interactionRules: [interactionRule],
      evaluationDate: EVALUATION_DATE,
    });
    expect(result.model).toBe('fixture-reconciliation-v1');
    expect(result.explanations).toHaveLength(7);
    expect(JSON.stringify(result.explanations)).not.toMatch(
      /\b(?:you should|must take|start taking|stop taking|skip|substitute|combine|change the dose)\b/i
    );
  });

  it('retries one unsafe live explanation and accepts only supplied candidate IDs', async () => {
    let calls = 0;
    const generator: ReconciliationExplanationGenerator = async (input) => {
      calls += 1;
      const candidateId = input.candidates[0].id;
      return {
        items: [
          {
            candidateId,
            explanation:
              calls === 1
                ? 'You should stop this medicine.'
                : 'Two records list different doses. Neither record identifies the current entry.',
            questionToAsk: 'Can the care team confirm which recorded dose is current?',
          },
        ],
      };
    };
    const result = await reconcileDocuments({
      config: {
        ...fixtureConfig,
        fixtureMode: false,
        mistralApiKey: 'synthetic-test-key',
      },
      documents: conflictingDocuments,
      interactionRules: [],
      evaluationDate: EVALUATION_DATE,
      generator,
    });
    expect(calls).toBe(2);
    expect(result.explanations[0].explanation).not.toContain('should');
  });

  it('fails safely after two malformed live explanations', async () => {
    let calls = 0;
    await expect(
      reconcileDocuments({
        config: {
          ...fixtureConfig,
          fixtureMode: false,
          mistralApiKey: 'synthetic-test-key',
        },
        documents: conflictingDocuments,
        interactionRules: [],
        evaluationDate: EVALUATION_DATE,
        generator: async () => {
          calls += 1;
          return { items: [] };
        },
      })
    ).rejects.toThrow('validation failed after one retry');
    expect(calls).toBe(2);
  });
});
