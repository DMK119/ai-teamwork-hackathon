import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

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

function citation(documentId: string, claimId: string | null): BriefingCitation {
  return { documentId, claimId };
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
        `${source.documentId}:${source.claimId ?? ''}`,
        source,
      ])
    ).values()
  );
}

export function buildBriefingPackSnapshot(
  database: DatabaseSync,
  residentId: string,
  generatedAt: Date
): BriefingPackSnapshot {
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
  const summary = buildResidentSummary(database, residentId);
  const openSignals = summary.flags.filter((flag) => flag.status === 'open');

  const disciplineSections = DISCIPLINE_ORDER.map((discipline) => ({
    discipline,
    items: caseFile.entries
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
    inputDocumentIds: documents.map((document) => document.id).sort(),
    reconciliationRunId: summary.latestRunId,
    changesSincePreviousConference: {
      sinceLabel: 'All confirmed records - no previous conference outcome is recorded yet',
      items: caseFile.entries.map(itemFromCaseFile),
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
