import type { DatabaseSync } from 'node:sqlite';
import axios from 'axios';
import { z } from 'zod';

import type { AppConfig } from '../config';
import {
  ClinicalAnswerSchema,
  type ClinicalAnswer,
  type ClinicalAudience,
  type ClinicalMessage,
  type DemoActor,
} from '../contracts';
import { getConfirmedDocuments } from '../routes/documents';
import { buildResidentSummary } from '../routes/reconciliation';

export interface ClinicalSource {
  sourceId: string;
  recordType: string;
  title: string;
  text: string;
  documentId: string;
  claimId: string | null;
  sourcePage: number | null;
  recordedAt: string;
}

const ModelAnswerSchema = z.object({
  summary: z.string().trim().min(1),
  recordFindings: z.array(z.string().trim().min(1)).max(12),
  generalInformation: z.array(z.string().trim().min(1)).max(8),
  table: z
    .object({
      title: z.string().trim().min(1),
      columns: z.array(z.string().trim().min(1)).min(1).max(8),
      rows: z.array(z.array(z.string())).max(100),
    })
    .nullable(),
  chart: z
    .object({
      title: z.string().trim().min(1),
      summary: z.string().trim().min(1),
      points: z
        .array(
          z.object({
            label: z.string().trim().min(1),
            value: z.number().finite(),
            unit: z.string().trim().min(1).nullable(),
            series: z.string().trim().min(1).nullable(),
          })
        )
        .min(1)
        .max(100),
    })
    .nullable(),
  citationSourceIds: z.array(z.string().trim().min(1)).max(20),
  insufficientData: z.boolean(),
  followUpPrompts: z.array(z.string().trim().min(1)).max(4),
});

const MODEL_ANSWER_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'summary',
    'recordFindings',
    'generalInformation',
    'table',
    'chart',
    'citationSourceIds',
    'insufficientData',
    'followUpPrompts',
  ],
  properties: {
    summary: { type: 'string' },
    recordFindings: { type: 'array', maxItems: 12, items: { type: 'string' } },
    generalInformation: { type: 'array', maxItems: 8, items: { type: 'string' } },
    table: {
      anyOf: [
        {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'columns', 'rows'],
          properties: {
            title: { type: 'string' },
            columns: {
              type: 'array',
              minItems: 1,
              maxItems: 8,
              items: { type: 'string' },
            },
            rows: {
              type: 'array',
              maxItems: 100,
              items: { type: 'array', items: { type: 'string' } },
            },
          },
        },
        { type: 'null' },
      ],
    },
    chart: {
      anyOf: [
        {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'summary', 'points'],
          properties: {
            title: { type: 'string' },
            summary: { type: 'string' },
            points: {
              type: 'array',
              minItems: 1,
              maxItems: 100,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['label', 'value', 'unit', 'series'],
                properties: {
                  label: { type: 'string' },
                  value: { type: 'number' },
                  unit: { anyOf: [{ type: 'string' }, { type: 'null' }] },
                  series: { anyOf: [{ type: 'string' }, { type: 'null' }] },
                },
              },
            },
          },
        },
        { type: 'null' },
      ],
    },
    citationSourceIds: { type: 'array', maxItems: 20, items: { type: 'string' } },
    insufficientData: { type: 'boolean' },
    followUpPrompts: { type: 'array', maxItems: 4, items: { type: 'string' } },
  },
} as const;

export type ModelClinicalAnswer = z.infer<typeof ModelAnswerSchema>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function stringList(value: unknown, limit: number): string[] {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  return values
    .map(nonEmptyString)
    .filter((item): item is string => item !== null)
    .slice(0, limit);
}

function parseJsonObject(content: string): unknown {
  const trimmed = content.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1];
  const candidate = fenced ?? trimmed;
  try {
    return JSON.parse(candidate);
  } catch (error) {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    throw error;
  }
}

function normaliseTable(value: unknown): ModelClinicalAnswer['table'] {
  if (!isObject(value)) return null;
  const title = nonEmptyString(value.title);
  const columns = stringList(value.columns, 8);
  const rows = Array.isArray(value.rows)
    ? value.rows
        .filter(Array.isArray)
        .slice(0, 100)
        .map((row) => row.map((cell) => String(cell ?? '')))
    : [];
  if (!title || columns.length === 0) return null;
  return { title, columns, rows };
}

function normaliseChart(value: unknown): ModelClinicalAnswer['chart'] {
  if (!isObject(value)) return null;
  const title = nonEmptyString(value.title);
  const summary = nonEmptyString(value.summary);
  const points = Array.isArray(value.points)
    ? value.points
        .filter(isObject)
        .map((point) => ({
          label: nonEmptyString(point.label),
          value:
            typeof point.value === 'number'
              ? point.value
              : typeof point.value === 'string'
                ? Number(point.value)
                : Number.NaN,
          unit: nonEmptyString(point.unit),
          series: nonEmptyString(point.series),
        }))
        .filter(
          (point): point is { label: string; value: number; unit: string | null; series: string | null } =>
            point.label !== null && Number.isFinite(point.value)
        )
        .slice(0, 100)
    : [];
  if (!title || !summary || points.length === 0) return null;
  return { title, summary, points };
}

function normaliseCitationIds(value: unknown): string[] {
  if (!Array.isArray(value)) return stringList(value, 20);
  return value
    .map((citation) => {
      if (typeof citation === 'string') return nonEmptyString(citation);
      if (!isObject(citation)) return null;
      return nonEmptyString(citation.sourceId ?? citation.source_id ?? citation.id);
    })
    .filter((item): item is string => item !== null)
    .slice(0, 20);
}

/**
 * Accepts the strict structured response and harmless JSON presentation drift.
 * Grounding is still enforced later by matching every citation to retrieved sources.
 */
export function parseModelClinicalAnswer(content: string): ModelClinicalAnswer {
  const raw = parseJsonObject(content);
  if (!isObject(raw)) return ModelAnswerSchema.parse(raw);
  const summary = raw.summary ?? raw.answer;
  const recordFindings = raw.recordFindings ?? raw.record_findings;
  const generalInformation = raw.generalInformation ?? raw.general_information;
  const citationSourceIds =
    raw.citationSourceIds ?? raw.citation_source_ids ?? raw.citations;
  const insufficientData = raw.insufficientData ?? raw.insufficient_data;
  const followUpPrompts = raw.followUpPrompts ?? raw.follow_up_prompts;
  return ModelAnswerSchema.parse({
    summary,
    recordFindings: stringList(recordFindings, 12),
    generalInformation: stringList(generalInformation, 8),
    table: normaliseTable(raw.table),
    chart: normaliseChart(raw.chart),
    citationSourceIds: normaliseCitationIds(citationSourceIds),
    insufficientData: typeof insufficientData === 'boolean' ? insufficientData : true,
    followUpPrompts: stringList(followUpPrompts, 4),
  });
}

function responseContentText(content: unknown): string | null {
  if (typeof content === 'string') return content.trim() || null;
  if (!Array.isArray(content)) return null;
  const text = content
    .map((part) =>
      isObject(part) ? nonEmptyString(part.text ?? part.content) : nonEmptyString(part)
    )
    .filter((part): part is string => part !== null)
    .join('');
  return text || null;
}

export interface ClinicalAgentInput {
  audience: ClinicalAudience;
  residentName: string;
  question: string;
  history: ClinicalMessage[];
  sources: ClinicalSource[];
  urgent: boolean;
}

export type ClinicalAnswerGenerator = (
  input: ClinicalAgentInput,
  config: AppConfig
) => Promise<ModelClinicalAnswer>;

export class ClinicalAgentError extends Error {}

function audienceForActor(actor: DemoActor): ClinicalAudience {
  if (actor.mode === 'self') return 'resident';
  if (actor.mode === 'caregiver') return 'family_caregiver';
  return 'clinical_staff';
}

function sourceText(parts: Array<string | null | undefined>): string {
  return parts.filter((part): part is string => Boolean(part?.trim())).join(' · ');
}

export function buildClinicalSources(
  database: DatabaseSync,
  residentId: string
): ClinicalSource[] {
  const documents = getConfirmedDocuments(database, residentId);
  const sources: ClinicalSource[] = [];
  for (const document of documents) {
    const recordedAt = document.documentDateAsWritten ?? document.confirmedAt;
    if (document.rawText.trim()) {
      sources.push({
        sourceId: `document:${document.id}`,
        recordType: 'clinical_document',
        title: document.originalFilename,
        text: document.rawText.trim().slice(0, 12_000),
        documentId: document.id,
        claimId: null,
        sourcePage: null,
        recordedAt,
      });
    }
    for (const claim of document.claims.medications) {
      sources.push({
        sourceId: `medication:${claim.id}`,
        recordType: 'medication',
        title: claim.nameAsWritten,
        text: sourceText([
          claim.nameAsWritten,
          claim.doseAsWritten,
          claim.routeAsWritten,
          claim.frequencyAsWritten,
          claim.timingAsWritten,
          claim.foodInstructionAsWritten,
          `Status: ${claim.status}`,
          claim.indicationAsWritten ? `Reason recorded: ${claim.indicationAsWritten}` : null,
          claim.prescriberAsWritten ? `Prescriber: ${claim.prescriberAsWritten}` : null,
        ]),
        documentId: document.id,
        claimId: claim.id,
        sourcePage: claim.sourcePage,
        recordedAt,
      });
    }
    for (const claim of document.claims.labResults) {
      sources.push({
        sourceId: `pathology:${claim.id}`,
        recordType: 'pathology_result',
        title: claim.testNameAsWritten,
        text: sourceText([
          claim.testNameAsWritten,
          claim.valueAsWritten,
          claim.unitAsWritten,
          claim.referenceRangeAsWritten
            ? `Reference range: ${claim.referenceRangeAsWritten}`
            : null,
          claim.collectionDateAsWritten
            ? `Collected: ${claim.collectionDateAsWritten}`
            : null,
        ]),
        documentId: document.id,
        claimId: claim.id,
        sourcePage: claim.sourcePage,
        recordedAt: claim.collectionDateAsWritten ?? recordedAt,
      });
    }
    for (const claim of document.claims.instructions) {
      sources.push({
        sourceId: `care-plan:${claim.id}`,
        recordType: claim.category === 'appointment' ? 'appointment' : 'care_plan',
        title: claim.category === 'appointment' ? 'Appointment or schedule' : 'Care instruction',
        text: sourceText([
          claim.instructionAsWritten,
          `State: ${claim.state}`,
          claim.dueDateAsWritten ? `Date: ${claim.dueDateAsWritten}` : null,
          claim.responsiblePartyAsWritten
            ? `Responsible: ${claim.responsiblePartyAsWritten}`
            : null,
        ]),
        documentId: document.id,
        claimId: claim.id,
        sourcePage: claim.sourcePage,
        recordedAt: claim.dueDateAsWritten ?? recordedAt,
      });
    }
    for (const claim of document.observations) {
      sources.push({
        sourceId: `observation:${claim.id}`,
        recordType:
          claim.category === 'symptoms_general'
            ? 'symptom_or_progress_note'
            : claim.category === 'tests_monitoring'
              ? 'vital_or_clinical_observation'
              : 'clinical_observation',
        title: claim.category.replaceAll('_', ' '),
        text: sourceText([
          claim.textAsWritten,
          claim.valueAsWritten,
          claim.unitAsWritten,
          claim.observedDateAsWritten ? `Observed: ${claim.observedDateAsWritten}` : null,
          document.discipline ? `Discipline: ${document.discipline}` : null,
        ]),
        documentId: document.id,
        claimId: claim.id,
        sourcePage: claim.sourcePage,
        recordedAt: claim.observedDateAsWritten ?? recordedAt,
      });
    }
  }

  const summary = buildResidentSummary(database, residentId);
  for (const flag of summary.flags.filter((item) => item.status === 'open')) {
    const evidence = flag.evidence[0];
    if (!evidence) continue;
    sources.push({
      sourceId: `signal:${flag.id}`,
      recordType: 'clinical_concern',
      title: flag.headline,
      text: sourceText([flag.explanation, `Question to confirm: ${flag.questionToAsk}`]),
      documentId: evidence.documentId,
      claimId: evidence.claimId,
      sourcePage: evidence.sourcePage,
      recordedAt: flag.createdAt,
    });
  }
  return sources;
}

const QUERY_EXPANSIONS: Record<string, string[]> = {
  cancer: ['oncology', 'tumour', 'tumor', 'chemotherapy', 'radiotherapy', 'treatment', 'diagnosis'],
  medication: ['medicine', 'drug', 'dose', 'dosage', 'prescription', 'tablet'],
  medicine: ['medication', 'drug', 'dose', 'dosage', 'prescription', 'tablet'],
  pathology: ['laboratory', 'lab', 'blood', 'test', 'result'],
  blood: ['pathology', 'laboratory', 'lab', 'test', 'result'],
  pressure: ['blood', 'bp', 'systolic', 'diastolic', 'vital', 'observation'],
  appointment: ['schedule', 'follow-up', 'referral', 'conference', 'planned'],
  nurse: ['registered_nurse', 'rn', 'progress', 'note', 'observation'],
  changed: ['change', 'trend', 'recent', 'progress', 'deterioration'],
  condition: ['diagnosis', 'symptom', 'treatment', 'progress'],
  symptom: ['pain', 'appetite', 'mobility', 'behaviour', 'condition'],
  overdue: ['due', 'planned', 'follow-up', 'assessment', 'appointment'],
};

function terms(value: string): Set<string> {
  const tokens = value.toLowerCase().match(/[\p{L}\p{N}-]+/gu) ?? [];
  const expanded = new Set(tokens.filter((token) => token.length > 1));
  for (const token of Array.from(expanded)) {
    for (const addition of QUERY_EXPANSIONS[token] ?? []) expanded.add(addition);
  }
  return expanded;
}

export function retrieveClinicalSources(
  allSources: ClinicalSource[],
  question: string,
  history: ClinicalMessage[],
  limit = 18
): ClinicalSource[] {
  const recentQuestions = history
    .filter((message) => message.role === 'user' && message.question)
    .slice(-3)
    .map((message) => message.question)
    .join(' ');
  const queryTerms = terms(`${question} ${recentQuestions}`);
  const scored = allSources.map((source, index) => {
    const haystack = `${source.recordType} ${source.title} ${source.text}`.toLowerCase();
    let score = 0;
    for (const term of queryTerms) {
      if (haystack.includes(term)) score += term.length > 5 ? 4 : 2;
    }
    if (/summari[sz]e|recent|latest|changed|trend|week|month/i.test(question)) {
      score += Math.max(0, 2 - index * 0.02);
    }
    if (/abnormal|concern|deteriorat|overdue|missed/i.test(question) && source.recordType === 'clinical_concern') {
      score += 8;
    }
    return { source, score, index };
  });
  scored.sort((left, right) => right.score - left.score || left.index - right.index);
  const matched = scored.filter((item) => item.score > 0);
  const selected = (matched.length > 0 ? matched : scored).slice(0, limit).map((item) => item.source);
  return Array.from(new Map(selected.map((source) => [source.sourceId, source])).values());
}

export function detectsUrgency(question: string): boolean {
  return /\b(chest pain|can(?:not|'t) breathe|difficulty breathing|severe bleeding|unresponsive|unconscious|stroke symptoms|face droop|new weakness|suicid(?:e|al)|overdose|rapid deterioration|significant deterioration|medical emergency)\b/i.test(
    question
  );
}

function roleInstructions(audience: ClinicalAudience): string {
  if (audience === 'clinical_staff') {
    return 'Write for registered nurses and clinical staff. Include exact dates, times, values, units, ranges, source details, and cautious trend comparisons. Use clinical terminology without adding a diagnosis.';
  }
  if (audience === 'family_caregiver') {
    return 'Write for an authorised family member or caregiver in plain language. Explain clinical terms briefly and focus on practical understanding and questions for the care team.';
  }
  return 'Write directly to the resident or patient in calm, plain language. Explain clinical terms briefly and avoid implying blame or certainty beyond the record.';
}

function promptHistory(history: ClinicalMessage[]): string {
  return history
    .slice(-8)
    .map((message) =>
      message.role === 'user'
        ? `USER: ${message.question}`
        : `ASSISTANT: ${message.answer?.summary ?? ''}`
    )
    .join('\n');
}

export const mistralClinicalAnswerGenerator: ClinicalAnswerGenerator = async (
  input,
  config
) => {
  if (!config.mistralApiKey) {
    throw new ClinicalAgentError('Mistral is not configured for clinical chat.');
  }
  const sourcePayload = input.sources.map((source) => ({
    sourceId: source.sourceId,
    recordType: source.recordType,
    title: source.title,
    recordedAt: source.recordedAt,
    text: source.text,
  }));
  const response = await axios.post(
    'https://api.mistral.ai/v1/chat/completions',
    {
      model: config.models.text,
      temperature: 0,
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'care_circle_clinical_answer',
          strict: true,
          schema: MODEL_ANSWER_JSON_SCHEMA,
        },
      },
      messages: [
        {
          role: 'system',
          content: [
            'You are a role-specific clinical-record assistant. Answer only from RETRIEVED_RECORDS for claims about this resident.',
            roleInstructions(input.audience),
            'Never invent a diagnosis, result, medicine, dose, date, event, trend, or explanation for why a medicine was prescribed.',
            'Separate recordFindings from generalInformation. General information must be clearly generic and must not be presented as part of the resident record.',
            'Every record-specific finding must be supported by a sourceId in citationSourceIds. Use only provided sourceIds.',
            'Include recorded dates and times in findings whenever provided. State that the data is insufficient when the retrieved records do not answer the question.',
            'For comparisons or trends, use a table and chart when useful. chart is null or {title, summary, points:[{label,value,unit,series}]}; include only numeric values explicitly present in the record, and do not infer a trend from only one value.',
            'If URGENT is true, keep the medical answer brief; the application adds a fixed urgent-care instruction.',
            'Return JSON with exactly: summary, recordFindings, generalInformation, table, chart, citationSourceIds, insufficientData, followUpPrompts.',
            'table is null or {title, columns, rows}. Return at most four short follow-up prompts.',
          ].join(' '),
        },
        {
          role: 'user',
          content: JSON.stringify({
            residentName: input.residentName,
            urgent: input.urgent,
            conversationHistory: promptHistory(input.history),
            question: input.question,
            RETRIEVED_RECORDS: sourcePayload,
          }),
        },
      ],
    },
    {
      headers: { Authorization: `Bearer ${config.mistralApiKey}` },
      timeout: 45_000,
    }
  );
  const content = responseContentText(response.data?.choices?.[0]?.message?.content);
  if (!content) {
    throw new ClinicalAgentError('Mistral returned no clinical answer.');
  }
  try {
    return parseModelClinicalAnswer(content);
  } catch (error) {
    const validationDetails =
      error instanceof z.ZodError
        ? error.issues.map((issue) => `${issue.path.join('.') || '<root>'}:${issue.code}`).join(', ')
        : error instanceof SyntaxError
          ? 'invalid-json'
          : 'unknown-format';
    console.error('[clinical-agent] rejected Mistral response', validationDetails);
    throw new ClinicalAgentError(
      'The clinical assistant could not format a safe answer. Please try again.'
    );
  }
};

function fixtureAnswer(input: ClinicalAgentInput): ModelClinicalAnswer {
  if (input.sources.length === 0) {
    return {
      summary: 'The available record does not contain enough information to answer that question.',
      recordFindings: [],
      generalInformation: [],
      table: null,
      chart: null,
      citationSourceIds: [],
      insufficientData: true,
      followUpPrompts: ['What information is available in the record?'],
    };
  }
  const cited = input.sources.slice(0, 4);
  const needsTable = /show|compare|trend|over time|latest results|last (week|month)/i.test(
    input.question
  );
  const chartPoints = cited.flatMap((source) => {
    const match = source.text.match(/(-?\d+(?:\.\d+)?)\s*([a-zA-Z%/]+)?/);
    if (!match) return [];
    return [{
      label: source.recordedAt,
      value: Number(match[1]),
      unit: match[2] ?? null,
      series: source.title,
    }];
  });
  return {
    summary:
      input.audience === 'clinical_staff'
        ? `Retrieved ${input.sources.length} relevant, timestamped clinical record entries for review.`
        : 'Here is what the available care record says. Please confirm clinical decisions with the care team.',
    recordFindings: cited.map(
      (source) => `${source.recordedAt}: ${source.title} — ${source.text.slice(0, 320)}`
    ),
    generalInformation: [],
    table: needsTable
      ? {
          title: 'Relevant record entries',
          columns: ['Recorded', 'Record', 'Details'],
          rows: cited.map((source) => [
            source.recordedAt,
            source.title,
            source.text.slice(0, 240),
          ]),
        }
      : null,
    chart:
      needsTable && chartPoints.length > 0
        ? {
            title: 'Numeric record trend',
            summary:
              chartPoints.length > 1
                ? 'These are the numeric values explicitly recorded in the retrieved entries.'
                : 'Only one relevant numeric value was retrieved, so a trend cannot be determined.',
            points: chartPoints,
          }
        : null,
    citationSourceIds: cited.map((source) => source.sourceId),
    insufficientData: false,
    followUpPrompts: ['Show the source records.', 'What should I confirm with the care team?'],
  };
}

export async function answerClinicalQuestion({
  database,
  config,
  actor,
  residentId,
  residentName,
  question,
  history,
  generator,
}: {
  database: DatabaseSync;
  config: AppConfig;
  actor: DemoActor;
  residentId: string;
  residentName: string;
  question: string;
  history: ClinicalMessage[];
  generator?: ClinicalAnswerGenerator;
}): Promise<ClinicalAnswer> {
  const audience = audienceForActor(actor);
  const allSources = buildClinicalSources(database, residentId);
  const sources = retrieveClinicalSources(allSources, question, history);
  const urgent = detectsUrgency(question);
  const input: ClinicalAgentInput = {
    audience,
    residentName,
    question,
    history,
    sources,
    urgent,
  };
  const generated = generator
    ? await generator(input, config)
    : config.fixtureMode
      ? fixtureAnswer(input)
      : await mistralClinicalAnswerGenerator(input, config);
  const sourceMap = new Map(sources.map((source) => [source.sourceId, source]));
  const citationIds = Array.from(new Set(generated.citationSourceIds)).filter((sourceId) =>
    sourceMap.has(sourceId)
  );
  const hasGroundedFindings = generated.recordFindings.length === 0 || citationIds.length > 0;
  const citations = citationIds.map((sourceId) => {
    const source = sourceMap.get(sourceId)!;
    return {
      sourceId,
      recordType: source.recordType,
      title: source.title,
      documentId: source.documentId,
      claimId: source.claimId,
      sourcePage: source.sourcePage,
      recordedAt: source.recordedAt,
      excerpt: source.text.slice(0, 500),
    };
  });
  return ClinicalAnswerSchema.parse({
    summary: hasGroundedFindings
      ? generated.summary
      : 'The generated answer did not contain valid record references, so it cannot be shown as a grounded answer.',
    recordFindings: hasGroundedFindings ? generated.recordFindings : [],
    generalInformation: generated.generalInformation,
    table: hasGroundedFindings ? generated.table : null,
    chart: hasGroundedFindings ? generated.chart : null,
    citations,
    insufficientData: generated.insufficientData || !hasGroundedFindings || sources.length === 0,
    urgent,
    urgentMessage: urgent
      ? 'Contact clinical staff immediately. If symptoms are severe or life-threatening, call your local emergency service now.'
      : null,
    followUpPrompts: generated.followUpPrompts,
    audience,
    model: generator
      ? 'injected-clinical-agent'
      : config.fixtureMode
        ? 'fixture-rag-agent'
        : config.models.text,
  });
}
