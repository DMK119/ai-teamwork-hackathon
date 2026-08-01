import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import axios from 'axios';
import { z } from 'zod';

import type { AppConfig } from '../config';
import {
  BriefingPackSnapshotSchema,
  type BriefingCitation,
  type BriefingItem,
  type BriefingPackSnapshot,
  type CaseFileEntry,
  type Discipline,
} from '../contracts';
import { getConfirmedDocuments } from '../routes/documents';
import { buildResidentSummary } from '../routes/reconciliation';
import { buildResidentCaseFile } from './caseFile';
import { buildClinicalSources, type ClinicalSource } from './clinicalAgent';

interface ResidentRow {
  id: string;
  display_name: string;
  room_label: string;
  next_conference_at: string | null;
}

const DISCIPLINE_ORDER: Array<Discipline | null> = [
  'registered_nurse',
  'general_practice',
  'dietetics',
  'physiotherapy',
  'pharmacy',
  'coordinator',
  null,
];

const BriefingAiModelSchema = z
  .object({
    overview: z.string().min(1),
    positives: z.array(
      z.object({ text: z.string().min(1), sourceIds: z.array(z.string().min(1)).min(1) }).strict()
    ),
    concerns: z.array(
      z.object({ text: z.string().min(1), sourceIds: z.array(z.string().min(1)).min(1) }).strict()
    ),
  })
  .strict();

type BriefingAiModel = z.infer<typeof BriefingAiModelSchema>;
export type BriefingAiSummaryGenerator = (
  sources: ClinicalSource[],
  residentName: string,
  config: AppConfig
) => Promise<BriefingAiModel>;

const mistralBriefingAiSummaryGenerator: BriefingAiSummaryGenerator = async (
  sources,
  residentName,
  config
) => {
  if (!config.mistralApiKey) throw new Error('Mistral is not configured.');
  const response = await axios.post(
    'https://api.mistral.ai/v1/chat/completions',
    {
      model: config.models.text,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'Create a concise clinical briefing overview from only the supplied record sources. Return JSON with exactly overview, positives, and concerns. positives and concerns are arrays of {text, sourceIds}. Include a positive only when the record clearly documents stability, improvement, completion, adherence, or another favourable finding. Include a concern only when the record documents a risk, deterioration, abnormality, conflict, overdue follow-up, or uncertainty. Do not invent or infer missing facts. Each item must cite one or more supplied sourceIds. Dates, values, and uncertainty must be preserved. If no positive or concern is supported, return an empty array for that category. The overview must clearly say when the record is insufficient. This is a report summary, not medical advice.',
        },
        {
          role: 'user',
          content: JSON.stringify({
            residentName,
            sources: sources.map((source) => ({
              sourceId: source.sourceId,
              type: source.recordType,
              recordedAt: source.recordedAt,
              text: source.text,
            })),
          }),
        },
      ],
    },
    {
      headers: { Authorization: `Bearer ${config.mistralApiKey}` },
      timeout: 45_000,
    }
  );
  const content = response.data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('Mistral returned no briefing summary.');
  }
  return BriefingAiModelSchema.parse(JSON.parse(content));
};

function fixtureBriefingSummary(sources: ClinicalSource[]): BriefingAiModel {
  const concerns = sources
    .filter((source) => source.recordType === 'clinical_concern')
    .slice(0, 6)
    .map((source) => ({ text: `${source.recordedAt}: ${source.text}`, sourceIds: [source.sourceId] }));
  const positivePattern = /\b(stable|improv(?:ed|ing)|completed|resolved|tolerating|no pain|within range|adherent)\b/i;
  const positives = sources
    .filter((source) => source.recordType !== 'clinical_concern' && positivePattern.test(source.text))
    .slice(0, 6)
    .map((source) => ({ text: `${source.recordedAt}: ${source.text}`, sourceIds: [source.sourceId] }));
  return {
    overview:
      sources.length === 0
        ? 'The confirmed record is insufficient to produce a summary.'
        : `This summary reviewed ${sources.length} confirmed, timestamped record entries. ${positives.length} positive finding(s) and ${concerns.length} concern(s) were explicitly supported by the record.`,
    positives,
    concerns,
  };
}

async function createBriefingAiSummary(
  database: DatabaseSync,
  residentId: string,
  residentName: string,
  generatedAt: Date,
  config: AppConfig,
  generator?: BriefingAiSummaryGenerator
) {
  const sources = buildClinicalSources(database, residentId);
  const generated = generator
    ? await generator(sources, residentName, config)
    : config.fixtureMode
      ? fixtureBriefingSummary(sources)
      : await mistralBriefingAiSummaryGenerator(sources, residentName, config);
  const sourceMap = new Map(sources.map((source) => [source.sourceId, source]));
  const mapItems = (items: BriefingAiModel['positives']): BriefingItem[] =>
    items.flatMap((item) => {
      const citations = uniqueCitations(
        item.sourceIds.flatMap((sourceId) => {
          const source = sourceMap.get(sourceId);
          return source ? [citation(source.documentId, source.claimId)] : [];
        })
      );
      return citations.length > 0 ? [{ text: item.text, citations }] : [];
    });
  return {
    overview: generated.overview,
    positives: mapItems(generated.positives),
    concerns: mapItems(generated.concerns),
    model: generator
      ? 'injected-briefing-agent'
      : config.fixtureMode
        ? 'fixture-briefing-agent'
        : config.models.text,
    generatedAt: generatedAt.toISOString(),
  };
}

function citation(documentId: string, claimId: string | null): BriefingCitation {
  return {
    sourceType: 'capture',
    documentId,
    claimId,
    conferenceId: null,
    conferenceItemId: null,
  };
}

function itemFromCaseFile(entry: CaseFileEntry): BriefingItem {
  return {
    text: entry.originalWording,
    citations: [citation(entry.captureId, entry.id)],
  };
}

function uniqueCitations(citations: BriefingCitation[]): BriefingCitation[] {
  return Array.from(
    new Map(
      citations.map((source) => [
        [
          source.sourceType,
          source.documentId ?? '',
          source.claimId ?? '',
          source.conferenceId ?? '',
          source.conferenceItemId ?? '',
        ].join(':'),
        source,
      ])
    ).values()
  );
}

export async function buildBriefingPackSnapshot(
  database: DatabaseSync,
  residentId: string,
  generatedAt: Date,
  config: AppConfig,
  generator?: BriefingAiSummaryGenerator
): Promise<BriefingPackSnapshot> {
  const resident = database
    .prepare(
      `SELECT id, display_name, room_label, next_conference_at
       FROM residents
       WHERE id = ?`
    )
    .get(residentId) as unknown as ResidentRow | undefined;
  if (!resident) throw new Error('Resident not found.');
  const documents = getConfirmedDocuments(database, residentId);
  if (documents.length === 0) throw new Error('No confirmed captures.');
  const caseFile = buildResidentCaseFile(database, residentId);
  const captureEntries = caseFile.entries.filter(
    (entry) => entry.sourceType === 'capture'
  );
  const summary = buildResidentSummary(database, residentId);
  const openSignals = summary.flags.filter((flag) => flag.status === 'open');
  const disciplineSections = DISCIPLINE_ORDER.map((discipline) => ({
    discipline,
    items: captureEntries
      .filter((entry) => entry.discipline === discipline)
      .map(itemFromCaseFile),
  })).filter((section) => section.items.length > 0);

  const questionsForTeam = openSignals.map((flag) => ({
    text: flag.questionToAsk,
    citations: uniqueCitations(
      flag.evidence.map((evidence) =>
        citation(evidence.documentId, evidence.claimId)
      )
    ),
  }));
  const aiSummary = await createBriefingAiSummary(
    database,
    residentId,
    resident.display_name,
    generatedAt,
    config,
    generator
  );

  return BriefingPackSnapshotSchema.parse({
    resident: {
      id: resident.id,
      displayName: resident.display_name,
      roomLabel: resident.room_label,
      nextConferenceAt: resident.next_conference_at,
    },
    generatedAt: generatedAt.toISOString(),
    summaryNotice:
      'AI-written briefing summary of confirmed demo records. Confirm every question with the care team. Not medical advice.',
    aiSummary,
    inputDocumentIds: documents.map((document) => document.id).sort(),
    reconciliationRunId: summary.latestRunId,
    changesSincePreviousConference: {
      sinceLabel: 'All confirmed records included in this briefing',
      items: captureEntries.map(itemFromCaseFile),
    },
    disciplineSections,
    documentedMedicines: summary.documentedMedications.map((medicine) => ({
      text: [
        medicine.nameAsWritten,
        medicine.doseAsWritten,
        medicine.frequencyAsWritten,
        medicine.status,
      ]
        .filter(Boolean)
        .join(' - '),
      citations: [citation(medicine.documentId, medicine.claimId)],
    })),
    openSignals,
    overdueAndUpcomingActions: summary.checklistItems.map((action) => ({
      text: [
        action.text,
        action.dueDateAsWritten ? `Date recorded: ${action.dueDateAsWritten}` : null,
      ]
        .filter(Boolean)
        .join(' - '),
      citations: [citation(action.documentId, action.claimId)],
    })),
    previousConferenceDecisions: [],
    unfinishedConferenceActions: [],
    questionsForTeam,
    sources: documents.map((document) => ({
      documentId: document.id,
      filename: document.originalFilename,
      discipline: document.discipline,
      providerAsWritten: document.providerAsWritten,
      documentDateAsWritten: document.documentDateAsWritten,
      confirmedAt: document.confirmedAt,
    })),
  });
}

function findReportLabPython(): string {
  const candidates = [
    process.env.CARE_CIRCLE_PYTHON,
    'python3',
    path.join(
      os.homedir(),
      '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3'
    ),
  ].filter((candidate): candidate is string => Boolean(candidate));
  for (const candidate of candidates) {
    const result = spawnSync(candidate, ['-c', 'import reportlab'], {
      encoding: 'utf8',
      timeout: 10_000,
    });
    if (result.status === 0) return candidate;
  }
  throw new Error(
    'PDF export requires Python with reportlab. Set CARE_CIRCLE_PYTHON to that Python executable.'
  );
}

function findRendererScript(): string {
  const candidates = [
    path.resolve(__dirname, '../../scripts/render-briefing-pack.py'),
    path.resolve(__dirname, '../scripts/render-briefing-pack.py'),
    path.resolve(process.cwd(), 'server/scripts/render-briefing-pack.py'),
    path.resolve(process.cwd(), 'scripts/render-briefing-pack.py'),
  ];
  const scriptPath = candidates.find((candidate) => fs.existsSync(candidate));
  if (scriptPath) return scriptPath;
  throw new Error('The briefing-pack PDF renderer script is unavailable.');
}

export function renderBriefingPackPdf(
  snapshot: BriefingPackSnapshot,
  outputPath: string
): void {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const inputPath = path.join(
    path.dirname(outputPath),
    `briefing-pack-${process.pid}-${randomUUID()}.json`
  );
  fs.writeFileSync(inputPath, JSON.stringify(snapshot, null, 2), { flag: 'wx' });
  const scriptPath = findRendererScript();
  try {
    const result = spawnSync(findReportLabPython(), [scriptPath, inputPath, outputPath], {
      encoding: 'utf8',
      timeout: 30_000,
      maxBuffer: 1024 * 1024,
    });
    if (result.status !== 0 || !fs.existsSync(outputPath)) {
      throw new Error(result.stderr.trim() || 'The PDF renderer did not create a file.');
    }
  } finally {
    if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
  }
}
