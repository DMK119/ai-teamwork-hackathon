import axios from 'axios';
import { z } from 'zod';

import type { AppConfig } from '../config';
import {
  ChecklistItemSchema,
  DocumentedMedicationSchema,
  ReconciliationFlagTypeSchema,
  ReviewPrioritySchema,
  type ChecklistItem,
  type ConfirmedDocument,
  type DocumentedMedication,
  type InteractionRule,
  type MedicationClaim,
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

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values)).sort();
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
            'Explain only the supplied deterministic reconciliation candidates. Keep every candidateId exactly once. Describe what the records contain without choosing a winner. Each question must ask a doctor or pharmacist to confirm the records. Never diagnose, recommend a dose, or tell anyone to start, stop, skip, substitute, combine, avoid, or change a medicine.',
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
    flags
      .filter((flag) => flag.status === 'open')
      .flatMap((flag) => flag.claimIds)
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
