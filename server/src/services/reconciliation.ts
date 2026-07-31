import axios from 'axios';
import { z } from 'zod';

import type { AppConfig } from '../config';
import {
  ChecklistItemSchema,
  DocumentedMedicationSchema,
  ReconciliationFlagTypeSchema,
  ReviewPrioritySchema,
  type ChecklistItem,
  type CareInstructionClaim,
  type ConfirmedDocument,
  type Discipline,
  type DocumentedMedication,
  type InteractionRule,
  type MedicationClaim,
  type ObservationClaim,
  type ReconciliationEvidence,
  type ReconciliationFlag,
} from '../contracts';
import { medicineSourceKey, normalizeMedicineName } from './medicineAliases';

const CandidateExplanationSchema = z
  .object({
    candidateId: z.string().min(1),
    explanation: z.string().trim().min(1).max(900),
    questionToAsk: z.string().trim().min(1).max(500),
  })
  .strict();

const CandidateExplanationsSchema = z
  .object({
    items: z.array(CandidateExplanationSchema),
  })
  .strict();

const EXPLANATION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['candidateId', 'explanation', 'questionToAsk'],
        properties: {
          candidateId: { type: 'string' },
          explanation: { type: 'string' },
          questionToAsk: { type: 'string' },
        },
      },
    },
  },
} as const;

const PROHIBITED_DIRECTION = [
  /\b(?:you|patient|they)\s+(?:should|must|need to|ought to)\b/i,
  /(?:^|[.!?]\s*)(?:please\s+)?(?:start|stop|skip|substitute|replace|combine|double|increase|decrease|reduce)\b/i,
  /\b(?:start|stop|skip|substitute|replace|combine|double|increase|decrease|reduce)\s+(?:taking|using|a dose|the dose)\b/i,
  /\b(?:take|avoid)\s+(?:this|that|the|these|those|a|an)\s+(?:medicine|medication|drug|dose|tablet)/i,
  /\b(?:diagnos(?:e|ed|is)|recommend(?:ed|s)?)\b/i,
  /(?:应该|建议|必须|诊断|确诊|开始服|停止服|停药|换药|更改剂量|加倍|减量|合用)/,
] as const;

const HEADLINES: Record<z.infer<typeof ReconciliationFlagTypeSchema>, string> = {
  different_dose: 'Different recorded doses',
  different_frequency: 'Different recorded schedules',
  conflicting_timing: 'Conflicting timing instructions',
  start_stop_conflict: 'Conflicting medicine status',
  possible_duplicate: 'Possible duplicate medicine record',
  possible_interaction: 'Possible interaction to confirm',
  missing_follow_up: 'Past-due follow-up not found in later records',
  weight_loss_without_follow_up: 'Weight loss without a later RN or GP follow-up',
  mobility_without_physio_response: 'Mobility concern without a later physiotherapy response',
  conflicting_dietary_instruction: 'Conflicting dietary or fluid instructions',
  unacknowledged_action: 'Assigned action not acknowledged by the responsible discipline',
  unclear_source: 'Unclear source information',
};

type FlagType = z.infer<typeof ReconciliationFlagTypeSchema>;
type ReviewPriority = z.infer<typeof ReviewPrioritySchema>;

export interface ReconciliationCandidate {
  id: string;
  type: FlagType;
  reviewPriority: ReviewPriority;
  headline: string;
  documentIds: string[];
  claimIds: string[];
  evidence: ReconciliationEvidence[];
  interactionRuleId: string | null;
  context: Record<string, string | string[]>;
}

export interface CandidateExplanation {
  candidateId: string;
  explanation: string;
  questionToAsk: string;
}

export interface ReconciliationExplanationInput {
  evaluationDate: string;
  candidates: ReconciliationCandidate[];
}

export type ReconciliationExplanationGenerator = (
  input: ReconciliationExplanationInput
) => Promise<unknown>;

export interface ReconciliationResult {
  candidates: ReconciliationCandidate[];
  explanations: CandidateExplanation[];
  model: string;
}

export class ReconciliationGenerationError extends Error {}

interface MedicationEvidence {
  document: ConfirmedDocument;
  claim: MedicationClaim;
  canonicalName: string;
}

interface InstructionEvidence {
  document: ConfirmedDocument;
  claim: CareInstructionClaim;
}

interface ObservationEvidence {
  document: ConfirmedDocument;
  claim: ObservationClaim;
}

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values)).sort();
}

function uniqueEvidence(items: ReconciliationEvidence[]): ReconciliationEvidence[] {
  return Array.from(
    new Map(items.map((item) => [`${item.documentId}:${item.claimId}`, item])).values()
  ).sort(
    (left, right) =>
      left.documentId.localeCompare(right.documentId) ||
      left.claimId.localeCompare(right.claimId)
  );
}

function medicationSignalEvidence(item: MedicationEvidence): ReconciliationEvidence {
  const claim = item.claim;
  return {
    documentId: item.document.id,
    claimId: claim.id,
    discipline: item.document.discipline,
    originalWording: [
      claim.nameAsWritten,
      claim.doseAsWritten,
      claim.routeAsWritten,
      claim.frequencyAsWritten,
      claim.timingAsWritten,
      claim.foodInstructionAsWritten,
      claim.status === 'stop' ? 'discontinued' : null,
    ]
      .filter(Boolean)
      .join(' · '),
    sourcePage: claim.sourcePage,
    sourceBlockIds: claim.sourceBlockIds,
  };
}

function instructionSignalEvidence(item: InstructionEvidence): ReconciliationEvidence {
  return {
    documentId: item.document.id,
    claimId: item.claim.id,
    discipline: item.document.discipline,
    originalWording: item.claim.instructionAsWritten,
    sourcePage: item.claim.sourcePage,
    sourceBlockIds: item.claim.sourceBlockIds,
  };
}

function observationSignalEvidence(item: ObservationEvidence): ReconciliationEvidence {
  return {
    documentId: item.document.id,
    claimId: item.claim.id,
    discipline: item.document.discipline,
    originalWording: item.claim.textAsWritten,
    sourcePage: item.claim.sourcePage,
    sourceBlockIds: item.claim.sourceBlockIds,
  };
}

function normalizeDose(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(/\s+/g, '')
    .replace(/milligrams?/g, 'mg')
    .replace(/micrograms?/g, 'mcg');
}

function normalizeFrequency(value: string): string {
  const normalized = value.toLocaleLowerCase().replace(/[.-]/g, ' ').replace(/\s+/g, ' ').trim();
  const aliases: Record<string, string> = {
    bid: 'twice daily',
    'once a day': 'once daily',
    'one time daily': 'once daily',
    'twice a day': 'twice daily',
    'two times daily': 'twice daily',
  };
  return aliases[normalized] ?? normalized;
}

function timingClass(claim: MedicationClaim): string | null {
  const text = [claim.timingAsWritten, claim.foodInstructionAsWritten]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase();
  if (!text) return null;
  if (/(?:empty stomach|before (?:food|a meal|meals?))/.test(text)) return 'empty_stomach';
  if (/(?:with|after) (?:food|a meal|meals?|breakfast)|breakfast/.test(text)) return 'with_food';
  if (/(?:morning|am\b)/.test(text)) return 'morning';
  if (/(?:night|evening|bedtime|pm\b)/.test(text)) return 'evening';
  return text.replace(/\s+/g, ' ').trim();
}

function parseDocumentDate(value: string | null): Date | null {
  if (!value) return null;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00.000Z`)
    : null;
  if (iso && !Number.isNaN(iso.getTime())) return iso;

  const match = value.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (!match) return null;
  const monthIndex = [
    'january',
    'february',
    'march',
    'april',
    'may',
    'june',
    'july',
    'august',
    'september',
    'october',
    'november',
    'december',
  ].indexOf(match[2].toLocaleLowerCase());
  if (monthIndex < 0) return null;
  const parsed = new Date(Date.UTC(Number(match[3]), monthIndex, Number(match[1])));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function instructionKeywords(value: string): Set<string> {
  const ignored = new Set([
    'and',
    'appointment',
    'book',
    'by',
    'completed',
    'due',
    'for',
    'follow',
    'followup',
    'the',
    'with',
  ]);
  return new Set(
    value
      .toLocaleLowerCase()
      .replace(/\d+/g, ' ')
      .replace(/[^a-z]+/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 2 && !ignored.has(word))
  );
}

function instructionsMatch(left: string, right: string): boolean {
  const leftKeywords = instructionKeywords(left);
  const rightKeywords = instructionKeywords(right);
  return Array.from(leftKeywords).some((word) => rightKeywords.has(word));
}

function medicationEvidence(documents: ConfirmedDocument[]): MedicationEvidence[] {
  return documents.flatMap((document) =>
    document.claims.medications
      .map((claim) => ({
        document,
        claim,
        canonicalName: normalizeMedicineName(claim.normalizedName ?? claim.nameAsWritten),
      }))
      .filter((item) => item.canonicalName.length > 0)
  );
}

function createCandidate({
  id,
  type,
  reviewPriority,
  evidence,
  interactionRuleId = null,
  context,
  extraDocumentIds = [],
}: {
  id: string;
  type: FlagType;
  reviewPriority: ReviewPriority;
  evidence: MedicationEvidence[];
  interactionRuleId?: string | null;
  context: Record<string, string | string[]>;
  extraDocumentIds?: string[];
}): ReconciliationCandidate {
  return {
    id,
    type,
    reviewPriority,
    headline: HEADLINES[type],
    documentIds: uniqueSorted([
      ...evidence.map((item) => item.document.id),
      ...extraDocumentIds,
    ]),
    claimIds: uniqueSorted(evidence.map((item) => item.claim.id)),
    evidence: uniqueEvidence(evidence.map(medicationSignalEvidence)),
    interactionRuleId,
    context,
  };
}

function sameMedicineCandidates(evidence: MedicationEvidence[]): ReconciliationCandidate[] {
  const candidates: ReconciliationCandidate[] = [];
  const groups = new Map<string, MedicationEvidence[]>();
  for (const item of evidence) {
    const current = groups.get(item.canonicalName) ?? [];
    current.push(item);
    groups.set(item.canonicalName, current);
  }

  for (const [canonicalName, group] of groups) {
    if (new Set(group.map((item) => item.document.id)).size < 2) continue;

    const doses = group.filter((item) => item.claim.doseAsWritten);
    if (new Set(doses.map((item) => normalizeDose(item.claim.doseAsWritten!))).size > 1) {
      candidates.push(
        createCandidate({
          id: `different_dose:${canonicalName}`,
          type: 'different_dose',
          reviewPriority: 'medium',
          evidence: doses,
          context: {
            medicine: canonicalName,
            recordedDoses: uniqueSorted(doses.map((item) => item.claim.doseAsWritten!)),
          },
        })
      );
    }

    const frequencies = group.filter((item) => item.claim.frequencyAsWritten);
    if (
      new Set(
        frequencies.map((item) => normalizeFrequency(item.claim.frequencyAsWritten!))
      ).size > 1
    ) {
      candidates.push(
        createCandidate({
          id: `different_frequency:${canonicalName}`,
          type: 'different_frequency',
          reviewPriority: 'medium',
          evidence: frequencies,
          context: {
            medicine: canonicalName,
            recordedFrequencies: uniqueSorted(
              frequencies.map((item) => item.claim.frequencyAsWritten!)
            ),
          },
        })
      );
    }

    const timed = group
      .map((item) => ({ item, className: timingClass(item.claim) }))
      .filter((item): item is { item: MedicationEvidence; className: string } =>
        Boolean(item.className)
      );
    if (new Set(timed.map((item) => item.className)).size > 1) {
      candidates.push(
        createCandidate({
          id: `conflicting_timing:${canonicalName}`,
          type: 'conflicting_timing',
          reviewPriority: 'medium',
          evidence: timed.map((item) => item.item),
          context: {
            medicine: canonicalName,
            recordedTiming: uniqueSorted(
              timed.flatMap(({ item }) =>
                [item.claim.timingAsWritten, item.claim.foodInstructionAsWritten].filter(
                  (value): value is string => Boolean(value)
                )
              )
            ),
          },
        })
      );
    }

    const active = group.filter((item) => item.claim.status !== 'stop');
    const stopped = group.filter((item) => item.claim.status === 'stop');
    if (active.length > 0 && stopped.length > 0) {
      candidates.push(
        createCandidate({
          id: `start_stop_conflict:${canonicalName}`,
          type: 'start_stop_conflict',
          reviewPriority: 'high',
          evidence: [...active, ...stopped],
          context: { medicine: canonicalName },
        })
      );
    }

    const activeSourceNames = new Set(
      active.map((item) => medicineSourceKey(item.claim.nameAsWritten))
    );
    if (active.length > 1 && activeSourceNames.size > 1) {
      candidates.push(
        createCandidate({
          id: `possible_duplicate:${canonicalName}`,
          type: 'possible_duplicate',
          reviewPriority: 'medium',
          evidence: active,
          context: {
            medicine: canonicalName,
            sourceNames: uniqueSorted(active.map((item) => item.claim.nameAsWritten)),
          },
        })
      );
    }
  }

  return candidates;
}

function interactionCandidates(
  evidence: MedicationEvidence[],
  rules: InteractionRule[]
): ReconciliationCandidate[] {
  const activeGroups = new Map<string, MedicationEvidence[]>();
  for (const item of evidence.filter((candidate) => candidate.claim.status !== 'stop')) {
    const current = activeGroups.get(item.canonicalName) ?? [];
    current.push(item);
    activeGroups.set(item.canonicalName, current);
  }

  return rules.flatMap((rule) => {
    const medicineA = normalizeMedicineName(rule.medicineA);
    const medicineB = normalizeMedicineName(rule.medicineB);
    const left = activeGroups.get(medicineA) ?? [];
    const right = activeGroups.get(medicineB) ?? [];
    if (left.length === 0 || right.length === 0 || medicineA === medicineB) return [];
    return [
      createCandidate({
        id: `possible_interaction:${rule.id}`,
        type: 'possible_interaction',
        reviewPriority: 'high',
        evidence: [...left, ...right],
        interactionRuleId: rule.id,
        context: {
          medicines: uniqueSorted([
            ...left.map((item) => item.claim.nameAsWritten),
            ...right.map((item) => item.claim.nameAsWritten),
          ]),
          ruleExplanation: rule.explanation,
        },
      }),
    ];
  });
}

function overdueCandidates(
  documents: ConfirmedDocument[],
  evaluationDate: Date
): ReconciliationCandidate[] {
  const candidates: ReconciliationCandidate[] = [];
  for (const document of documents) {
    for (const claim of document.claims.instructions) {
      if (claim.state !== 'planned' || !claim.dueDateIso) continue;
      const dueDate = new Date(`${claim.dueDateIso}T00:00:00.000Z`);
      if (Number.isNaN(dueDate.getTime()) || dueDate >= evaluationDate) continue;

      const laterDocuments = documents.filter((candidate) => {
        if (candidate.id === document.id) return false;
        const documentDate = parseDocumentDate(candidate.documentDateAsWritten);
        return documentDate ? documentDate > dueDate : false;
      });
      if (laterDocuments.length === 0) continue;

      const resolvedLater = laterDocuments.some((candidate) =>
        candidate.claims.instructions.some(
          (laterClaim) =>
            laterClaim.category === claim.category &&
            ['completed', 'cancelled'].includes(laterClaim.state) &&
            instructionsMatch(claim.instructionAsWritten, laterClaim.instructionAsWritten)
        )
      );
      if (resolvedLater) continue;

      candidates.push({
        id: `missing_follow_up:${claim.id}`,
        type: 'missing_follow_up',
        reviewPriority: 'medium',
        headline: HEADLINES.missing_follow_up,
        documentIds: uniqueSorted([
          document.id,
          ...laterDocuments.map((candidate) => candidate.id),
        ]),
        claimIds: [claim.id],
        evidence: [instructionSignalEvidence({ document, claim })],
        interactionRuleId: null,
        context: {
          instruction: claim.instructionAsWritten,
          dueDate: claim.dueDateAsWritten ?? claim.dueDateIso,
        },
      });
    }
  }
  return candidates;
}

function documentDate(document: ConfirmedDocument): Date {
  return parseDocumentDate(document.documentDateAsWritten) ?? new Date(document.confirmedAt);
}

function isLaterDocument(
  candidate: ConfirmedDocument,
  source: ConfirmedDocument
): boolean {
  return (
    candidate.id !== source.id &&
    documentDate(candidate).getTime() > documentDate(source).getTime()
  );
}

function allCareText(document: ConfirmedDocument): string {
  return [
    ...document.observations.map((claim) => claim.textAsWritten),
    ...document.claims.instructions.map((claim) => claim.instructionAsWritten),
  ]
    .join(' ')
    .toLocaleLowerCase();
}

function weightFollowUpCandidates(
  documents: ConfirmedDocument[]
): ReconciliationCandidate[] {
  const concerns: ObservationEvidence[] = documents.flatMap((document) =>
    document.discipline === 'dietetics'
      ? document.observations
          .filter(
            (claim) =>
              claim.category === 'nutrition_weight' &&
              /(?:weight\s+(?:loss|drop|down|decreas)|lost\s+\d|unplanned\s+weight)/i.test(
                claim.textAsWritten
              )
          )
          .map((claim) => ({ document, claim }))
      : []
  );

  return concerns.flatMap((concern) => {
    const followedUp = documents.some(
      (document) =>
        isLaterDocument(document, concern.document) &&
        ['registered_nurse', 'general_practice'].includes(document.discipline ?? '') &&
        /(?:weight|nutrition|diet)/i.test(allCareText(document))
    );
    if (followedUp) return [];
    return [
      {
        id: `weight_loss_without_follow_up:${concern.claim.id}`,
        type: 'weight_loss_without_follow_up' as const,
        reviewPriority: 'medium' as const,
        headline: HEADLINES.weight_loss_without_follow_up,
        documentIds: [concern.document.id],
        claimIds: [concern.claim.id],
        evidence: [observationSignalEvidence(concern)],
        interactionRuleId: null,
        context: {
          sourceDiscipline: 'dietetics',
          expectedDisciplines: ['registered_nurse', 'general_practice'],
        },
      },
    ];
  });
}

function mobilityResponseCandidates(
  documents: ConfirmedDocument[]
): ReconciliationCandidate[] {
  const concerns: ObservationEvidence[] = documents.flatMap((document) =>
    document.discipline !== 'physiotherapy'
      ? document.observations
          .filter(
            (claim) =>
              claim.category === 'mobility_falls' &&
              /(?:fall|unsteady|mobility concern|difficulty|unable|declin|pain.*walk)/i.test(
                claim.textAsWritten
              )
          )
          .map((claim) => ({ document, claim }))
      : []
  );

  return concerns.flatMap((concern) => {
    const responseFound = documents.some(
      (document) =>
        document.discipline === 'physiotherapy' &&
        isLaterDocument(document, concern.document) &&
        /(?:walk|mobility|fall|gait|transfer|balance)/i.test(allCareText(document))
    );
    if (responseFound) return [];
    return [
      {
        id: `mobility_without_physio_response:${concern.claim.id}`,
        type: 'mobility_without_physio_response' as const,
        reviewPriority: 'medium' as const,
        headline: HEADLINES.mobility_without_physio_response,
        documentIds: [concern.document.id],
        claimIds: [concern.claim.id],
        evidence: [observationSignalEvidence(concern)],
        interactionRuleId: null,
        context: {
          sourceDiscipline: concern.document.discipline ?? 'patient_or_caregiver',
          expectedDiscipline: 'physiotherapy',
        },
      },
    ];
  });
}

type NutritionDirection =
  | 'restrict_fluid'
  | 'encourage_fluid'
  | 'high_protein'
  | 'low_protein';

function nutritionDirection(text: string): NutritionDirection | null {
  const normalized = text.toLocaleLowerCase();
  if (
    /(?:restrict|limit).{0,24}(?:fluid|water|drink)|(?:fluid|water|drink).{0,24}(?:restrict|limit)/.test(
      normalized
    )
  ) {
    return 'restrict_fluid';
  }
  if (
    /(?:encourage|increase|offer|extra).{0,24}(?:fluid|water|drink)|(?:fluid|water|drink).{0,24}(?:encourage|increase)/.test(
      normalized
    )
  ) {
    return 'encourage_fluid';
  }
  if (/(?:high|increase|extra).{0,16}protein/.test(normalized)) return 'high_protein';
  if (/(?:low|limit|restrict).{0,16}protein/.test(normalized)) return 'low_protein';
  return null;
}

function dietaryConflictCandidates(
  documents: ConfirmedDocument[]
): ReconciliationCandidate[] {
  const evidence = [
    ...documents.flatMap((document) =>
      document.observations
        .filter((claim) =>
          ['nutrition_weight', 'care_instruction'].includes(claim.category)
        )
        .map((claim) => ({
          document,
          claimId: claim.id,
          wording: claim.textAsWritten,
          signal: observationSignalEvidence({ document, claim }),
        }))
    ),
    ...documents.flatMap((document) =>
      document.claims.instructions.map((claim) => ({
        document,
        claimId: claim.id,
        wording: claim.instructionAsWritten,
        signal: instructionSignalEvidence({ document, claim }),
      }))
    ),
  ]
    .map((item) => ({ ...item, direction: nutritionDirection(item.wording) }))
    .filter(
      (
        item
      ): item is typeof item & {
        direction: NutritionDirection;
      } => item.direction !== null
    );
  const opposing = new Map<NutritionDirection, NutritionDirection>([
    ['restrict_fluid', 'encourage_fluid'],
    ['encourage_fluid', 'restrict_fluid'],
    ['high_protein', 'low_protein'],
    ['low_protein', 'high_protein'],
  ]);
  const candidates: ReconciliationCandidate[] = [];
  for (let leftIndex = 0; leftIndex < evidence.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < evidence.length; rightIndex += 1) {
      const left = evidence[leftIndex];
      const right = evidence[rightIndex];
      if (
        left.document.id === right.document.id ||
        left.document.discipline === right.document.discipline ||
        opposing.get(left.direction) !== right.direction
      ) {
        continue;
      }
      const claimIds = uniqueSorted([left.claimId, right.claimId]);
      candidates.push({
        id: `conflicting_dietary_instruction:${claimIds.join(':')}`,
        type: 'conflicting_dietary_instruction',
        reviewPriority: 'high',
        headline: HEADLINES.conflicting_dietary_instruction,
        documentIds: uniqueSorted([left.document.id, right.document.id]),
        claimIds,
        evidence: uniqueEvidence([left.signal, right.signal]),
        interactionRuleId: null,
        context: {
          recordedDirections: uniqueSorted([left.direction, right.direction]),
        },
      });
    }
  }
  return candidates;
}

function responsibleDiscipline(value: string | null): Discipline | null {
  const normalized = value?.toLocaleLowerCase() ?? '';
  if (/\b(?:rn|nurse|nursing)\b/.test(normalized)) return 'registered_nurse';
  if (/\b(?:physio|physiotherapy|physiotherapist)\b/.test(normalized)) {
    return 'physiotherapy';
  }
  if (/\b(?:dietitian|dietetics)\b/.test(normalized)) return 'dietetics';
  if (/\b(?:gp|doctor|general practice)\b/.test(normalized)) return 'general_practice';
  if (/\b(?:pharmacist|pharmacy)\b/.test(normalized)) return 'pharmacy';
  if (/\bcoordinator\b/.test(normalized)) return 'coordinator';
  return null;
}

function unacknowledgedActionCandidates(
  documents: ConfirmedDocument[],
  evaluationDate: Date
): ReconciliationCandidate[] {
  const assigned: InstructionEvidence[] = documents.flatMap((document) =>
    document.claims.instructions
      .filter(
        (claim) =>
          claim.state === 'planned' &&
          responsibleDiscipline(claim.responsiblePartyAsWritten) !== null
      )
      .map((claim) => ({ document, claim }))
  );

  return assigned.flatMap((action) => {
    const target = responsibleDiscipline(action.claim.responsiblePartyAsWritten)!;
    const laterDocuments = documents.filter((document) =>
      isLaterDocument(document, action.document)
    );
    const dueDate = action.claim.dueDateIso
      ? new Date(`${action.claim.dueDateIso}T00:00:00.000Z`)
      : null;
    if (
      laterDocuments.length === 0 &&
      (!dueDate || Number.isNaN(dueDate.getTime()) || dueDate >= evaluationDate)
    ) {
      return [];
    }
    const acknowledged = laterDocuments.some(
      (document) =>
        document.discipline === target &&
        (document.claims.instructions.some(
          (claim) =>
            ['completed', 'cancelled'].includes(claim.state) &&
            instructionsMatch(action.claim.instructionAsWritten, claim.instructionAsWritten)
        ) ||
          /(?:acknowledged|reviewed|completed|done|discussed)/i.test(allCareText(document)))
    );
    if (acknowledged) return [];
    return [
      {
        id: `unacknowledged_action:${action.claim.id}`,
        type: 'unacknowledged_action' as const,
        reviewPriority: 'medium' as const,
        headline: HEADLINES.unacknowledged_action,
        documentIds: [action.document.id],
        claimIds: [action.claim.id],
        evidence: [instructionSignalEvidence(action)],
        interactionRuleId: null,
        context: {
          responsibleDiscipline: target,
          responsibleParty: action.claim.responsiblePartyAsWritten ?? target,
        },
      },
    ];
  });
}

export function detectReconciliationCandidates({
  documents,
  interactionRules,
  evaluationDate,
}: {
  documents: ConfirmedDocument[];
  interactionRules: InteractionRule[];
  evaluationDate: Date;
}): ReconciliationCandidate[] {
  const evidence = medicationEvidence(documents);
  return [
    ...sameMedicineCandidates(evidence),
    ...interactionCandidates(evidence, interactionRules),
    ...overdueCandidates(documents, evaluationDate),
    ...weightFollowUpCandidates(documents),
    ...mobilityResponseCandidates(documents),
    ...dietaryConflictCandidates(documents),
    ...unacknowledgedActionCandidates(documents, evaluationDate),
  ].sort((left, right) => left.id.localeCompare(right.id));
}

function fixtureExplanation(candidate: ReconciliationCandidate): CandidateExplanation {
  const medicine =
    typeof candidate.context.medicine === 'string'
      ? candidate.context.medicine
      : 'this medicine';
  const templates: Record<FlagType, { explanation: string; questionToAsk: string }> = {
    different_dose: {
      explanation: `Two confirmed records list different doses for ${medicine}. The records do not show which entry is current.`,
      questionToAsk: 'Can the care team confirm which recorded dose is current?',
    },
    different_frequency: {
      explanation: `Two confirmed records list different schedules for ${medicine}. The records do not show which entry is current.`,
      questionToAsk: 'Can the care team confirm which recorded schedule is current?',
    },
    conflicting_timing: {
      explanation: `Two confirmed records list conflicting timing details for ${medicine}. The records do not show which entry is current.`,
      questionToAsk: 'Can the care team confirm which timing instruction is current?',
    },
    start_stop_conflict: {
      explanation: `One confirmed record marks ${medicine} as newly prescribed, while another marks it as discontinued. The records do not show which entry is current.`,
      questionToAsk: 'Can the care team confirm which medicine status is current?',
    },
    possible_duplicate: {
      explanation: `Confirmed records use different names that map to ${medicine} for comparison. They may refer to the same medicine.`,
      questionToAsk: 'Can a pharmacist confirm whether these records refer to the same medicine?',
    },
    possible_interaction: {
      explanation: `${String(candidate.context.ruleExplanation)} This app cannot determine what is appropriate for an individual person.`,
      questionToAsk: 'Can a doctor or pharmacist confirm whether these medicines may interact?',
    },
    missing_follow_up: {
      explanation: `A confirmed record lists a follow-up due ${String(candidate.context.dueDate)}. It was not found as completed or cancelled in later confirmed records.`,
      questionToAsk: 'Can the care team confirm whether this follow-up has already happened?',
    },
    weight_loss_without_follow_up: {
      explanation:
        'A dietitian record notes weight loss. A later confirmed RN or GP follow-up about weight or nutrition was not found.',
      questionToAsk: 'Can the RN or GP confirm whether this weight change has been reviewed?',
    },
    mobility_without_physio_response: {
      explanation:
        'A confirmed record notes a mobility concern. A later confirmed physiotherapy response was not found.',
      questionToAsk:
        'Can the physiotherapy team confirm whether this mobility concern has been reviewed?',
    },
    conflicting_dietary_instruction: {
      explanation:
        'Confirmed records from different disciplines contain opposing dietary or fluid instructions. The records do not identify a current instruction.',
      questionToAsk:
        'Can the care team confirm which recorded dietary or fluid instruction is current?',
    },
    unacknowledged_action: {
      explanation:
        'A confirmed record assigns an action to a care discipline, but a later acknowledgement from that discipline was not found.',
      questionToAsk:
        'Can the responsible discipline confirm whether this assigned action has been received?',
    },
    unclear_source: {
      explanation: 'A confirmed source contains information that remains unclear.',
      questionToAsk: 'Can the care team confirm what the source was intended to record?',
    },
  };
  return { candidateId: candidate.id, ...templates[candidate.type] };
}

function validateExplanations(
  candidates: ReconciliationCandidate[],
  explanations: CandidateExplanation[]
): CandidateExplanation[] {
  const expectedIds = candidates.map((candidate) => candidate.id);
  const receivedIds = explanations.map((item) => item.candidateId);
  if (
    receivedIds.length !== expectedIds.length ||
    new Set(receivedIds).size !== receivedIds.length ||
    expectedIds.some((id) => !receivedIds.includes(id))
  ) {
    throw new ReconciliationGenerationError(
      'The reconciliation explanation did not cover every supplied candidate exactly once.'
    );
  }
  for (const item of explanations) {
    if (
      PROHIBITED_DIRECTION.some(
        (pattern) => pattern.test(item.explanation) || pattern.test(item.questionToAsk)
      )
    ) {
      throw new ReconciliationGenerationError(
        `The reconciliation explanation for ${item.candidateId} added a prohibited medical direction.`
      );
    }
  }
  return explanations;
}

async function generateLiveExplanations(
  config: AppConfig,
  input: ReconciliationExplanationInput
): Promise<unknown> {
  if (!config.mistralApiKey) {
    throw new ReconciliationGenerationError('Live reconciliation is not configured.');
  }
  const response = await axios.post(
    'https://api.mistral.ai/v1/chat/completions',
    {
      model: config.models.reconciliation,
      temperature: 0,
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'care_circle_reconciliation_explanations',
          strict: true,
          schema: EXPLANATION_JSON_SCHEMA,
        },
      },
      messages: [
        {
          role: 'system',
          content:
            'Explain only the supplied deterministic reconciliation candidates. Keep every candidateId exactly once. Describe what the records contain without choosing a winner. Each question must ask the relevant care-team discipline to confirm the records. Never diagnose, recommend treatment or a dose, or tell anyone to start, stop, skip, substitute, combine, avoid, or change a medicine.',
        },
        { role: 'user', content: JSON.stringify(input) },
      ],
    },
    {
      headers: { Authorization: `Bearer ${config.mistralApiKey}` },
      timeout: 45_000,
    }
  );
  const content = z
    .object({
      choices: z.array(
        z.object({
          message: z.object({ content: z.string() }).passthrough(),
        })
      ),
    })
    .passthrough()
    .parse(response.data).choices[0]?.message.content;
  if (!content) {
    throw new ReconciliationGenerationError('Mistral returned no reconciliation explanation.');
  }
  return JSON.parse(content);
}

export async function reconcileDocuments({
  config,
  documents,
  interactionRules,
  evaluationDate,
  generator,
}: {
  config: AppConfig;
  documents: ConfirmedDocument[];
  interactionRules: InteractionRule[];
  evaluationDate: Date;
  generator?: ReconciliationExplanationGenerator;
}): Promise<ReconciliationResult> {
  const candidates = detectReconciliationCandidates({
    documents,
    interactionRules,
    evaluationDate,
  });
  if (candidates.length === 0) {
    return {
      candidates,
      explanations: [],
      model: config.fixtureMode ? 'fixture-reconciliation-v1' : config.models.reconciliation,
    };
  }

  if (config.fixtureMode) {
    const explanations = candidates.map(fixtureExplanation);
    return {
      candidates,
      explanations: validateExplanations(candidates, explanations),
      model: 'fixture-reconciliation-v1',
    };
  }

  const generate =
    generator ??
    ((input: ReconciliationExplanationInput) => generateLiveExplanations(config, input));
  let valid: CandidateExplanation[] | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const parsed = CandidateExplanationsSchema.parse(
        await generate({
          evaluationDate: evaluationDate.toISOString().slice(0, 10),
          candidates,
        })
      );
      valid = validateExplanations(candidates, parsed.items);
      break;
    } catch {
      // Retry one malformed or unsafe response using the same deterministic candidates.
    }
  }
  if (!valid) {
    throw new ReconciliationGenerationError(
      'Reconciliation explanation validation failed after one retry.'
    );
  }
  return { candidates, explanations: valid, model: config.models.reconciliation };
}

export function buildDocumentedMedications(
  documents: ConfirmedDocument[]
): DocumentedMedication[] {
  return documents.flatMap((document) =>
    document.claims.medications.map((claim) =>
      DocumentedMedicationSchema.parse({
        claimId: claim.id,
        documentId: document.id,
        nameAsWritten: claim.nameAsWritten,
        normalizedName: normalizeMedicineName(claim.normalizedName ?? claim.nameAsWritten),
        doseAsWritten: claim.doseAsWritten,
        frequencyAsWritten: claim.frequencyAsWritten,
        status: claim.status,
        sourcePage: claim.sourcePage,
        sourceBlockIds: claim.sourceBlockIds,
      })
    )
  );
}

export function buildChecklistItems(
  documents: ConfirmedDocument[],
  flags: Array<Pick<ReconciliationFlag, 'claimIds' | 'status'>>
): ChecklistItem[] {
  const conflictedClaimIds = new Set(
    flags.flatMap((flag) => flag.claimIds)
  );
  return documents.flatMap((document) =>
    document.claims.instructions
      .filter(
        (claim) => claim.state === 'planned' && !conflictedClaimIds.has(claim.id)
      )
      .map((claim) =>
        ChecklistItemSchema.parse({
          id: `checklist:${claim.id}`,
          claimId: claim.id,
          documentId: document.id,
          text: claim.instructionAsWritten,
          category: claim.category,
          dueDateAsWritten: claim.dueDateAsWritten,
          dueDateIso: claim.dueDateIso,
          sourcePage: claim.sourcePage,
          sourceBlockIds: claim.sourceBlockIds,
        })
      )
  );
}
