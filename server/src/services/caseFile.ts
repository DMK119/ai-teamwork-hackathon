import type { DatabaseSync } from 'node:sqlite';

import {
  ResidentCaseFileSchema,
  type CaseFileEntry,
  type ConfirmedDocument,
  type Discipline,
  type ResidentCaseFile,
} from '../contracts';
import { getConfirmedDocuments } from '../routes/documents';

interface CaptureAuthorRow {
  capture_id: string;
  author_id: string;
  author_display_name: string;
}

interface ConferenceDecisionEntryRow {
  id: string;
  conference_id: string;
  decision_as_written: string;
  confirmed_at: string;
  author_id: string;
  author_display_name: string;
}

interface ConferenceActionEntryRow {
  id: string;
  conference_id: string;
  action_as_written: string;
  responsible_discipline: Discipline | null;
  due_date_as_written: string | null;
  status: 'open' | 'acknowledged' | 'completed' | 'cancelled';
  confirmed_at: string;
  author_id: string;
  author_display_name: string;
}

function sourceTiming(
  document: ConfirmedDocument,
  sourceBlockIds: string[]
): { sourceStartSeconds: number | null; sourceEndSeconds: number | null } {
  const segments = document.transcriptSegments.filter((item) =>
    sourceBlockIds.includes(item.id)
  );
  return {
    sourceStartSeconds:
      segments.length > 0
        ? Math.min(...segments.map((segment) => segment.startSeconds))
        : null,
    sourceEndSeconds:
      segments.length > 0
        ? Math.max(...segments.map((segment) => segment.endSeconds))
        : null,
  };
}

function sourceEntry(
  document: ConfirmedDocument,
  author: CaptureAuthorRow,
  source: {
    id: string;
    confidence: CaseFileEntry['confidence'];
    sourcePage: number | null;
    sourceBlockIds: string[];
  }
) {
  return {
    id: source.id,
    captureId: document.id,
    sourceType: 'capture' as const,
    conferenceId: null,
    actionItemStatus: null,
    discipline: document.discipline,
    authorId: author.author_id,
    authorDisplayName: author.author_display_name,
    confirmedAt: document.confirmedAt,
    confidence: source.confidence,
    sourcePage: source.sourcePage,
    sourceBlockIds: source.sourceBlockIds,
    ...sourceTiming(document, source.sourceBlockIds),
  };
}

export function buildResidentCaseFile(
  database: DatabaseSync,
  residentId: string,
  discipline?: Discipline
): ResidentCaseFile {
  const documents = getConfirmedDocuments(database, residentId);
  const authorRows = database
    .prepare(
      `SELECT
         d.id AS capture_id,
         d.created_by_actor_id AS author_id,
         da.display_name AS author_display_name
       FROM documents d
       JOIN demo_actors da ON da.id = d.created_by_actor_id
       WHERE d.resident_id = ?`
    )
    .all(residentId) as unknown as CaptureAuthorRow[];
  const authors = new Map(authorRows.map((row) => [row.capture_id, row]));
  const entries: CaseFileEntry[] = [];

  for (const document of documents) {
    if (discipline && document.discipline !== discipline) continue;
    const author = authors.get(document.id);
    if (!author) throw new Error(`Capture ${document.id} has no author.`);

    for (const claim of document.claims.medications) {
      entries.push({
        ...sourceEntry(document, author, claim),
        entryType: 'medication',
        category: 'medication',
        originalWording: [
          claim.nameAsWritten,
          claim.doseAsWritten,
          claim.routeAsWritten,
          claim.frequencyAsWritten,
          claim.timingAsWritten,
          claim.foodInstructionAsWritten,
        ]
          .filter(Boolean)
          .join(' · '),
        valueAsWritten: claim.doseAsWritten,
        unitAsWritten: null,
        observedDateAsWritten: document.documentDateAsWritten,
      });
    }
    for (const claim of document.claims.instructions) {
      entries.push({
        ...sourceEntry(document, author, claim),
        entryType: 'instruction',
        category: claim.category,
        originalWording: claim.instructionAsWritten,
        valueAsWritten: null,
        unitAsWritten: null,
        observedDateAsWritten: claim.dueDateAsWritten,
      });
    }
    for (const claim of document.claims.labResults) {
      entries.push({
        ...sourceEntry(document, author, claim),
        entryType: 'lab_result',
        category: 'tests_monitoring',
        originalWording: [
          claim.testNameAsWritten,
          claim.valueAsWritten,
          claim.unitAsWritten,
          claim.referenceRangeAsWritten,
          claim.collectionDateAsWritten,
        ]
          .filter(Boolean)
          .join(' · '),
        valueAsWritten: claim.valueAsWritten,
        unitAsWritten: claim.unitAsWritten,
        observedDateAsWritten: claim.collectionDateAsWritten,
      });
    }
    for (const claim of document.observations) {
      entries.push({
        ...sourceEntry(document, author, claim),
        entryType: 'observation',
        category: claim.category,
        originalWording: claim.textAsWritten,
        valueAsWritten: claim.valueAsWritten,
        unitAsWritten: claim.unitAsWritten,
        observedDateAsWritten: claim.observedDateAsWritten,
      });
    }
  }

  if (!discipline || discipline === 'coordinator') {
    const decisions = database
      .prepare(
        `SELECT
           cd.id,
           cd.conference_id,
           cd.decision_as_written,
           cd.confirmed_at,
           cd.confirmed_by_actor_id AS author_id,
           da.display_name AS author_display_name
         FROM conference_decisions cd
         JOIN demo_actors da ON da.id = cd.confirmed_by_actor_id
         WHERE cd.resident_id = ?`
      )
      .all(residentId) as unknown as ConferenceDecisionEntryRow[];
    for (const decision of decisions) {
      entries.push({
        id: decision.id,
        captureId: decision.conference_id,
        sourceType: 'conference',
        conferenceId: decision.conference_id,
        actionItemStatus: null,
        entryType: 'conference_decision',
        category: 'conference_decision',
        originalWording: decision.decision_as_written,
        valueAsWritten: null,
        unitAsWritten: null,
        observedDateAsWritten: null,
        discipline: 'coordinator',
        authorId: decision.author_id,
        authorDisplayName: decision.author_display_name,
        confirmedAt: decision.confirmed_at,
        confidence: 'high',
        sourcePage: null,
        sourceBlockIds: [],
        sourceStartSeconds: null,
        sourceEndSeconds: null,
      });
    }
  }

  const actionRows = database
    .prepare(
      `SELECT
         ai.id,
         ai.conference_id,
         ai.action_as_written,
         ai.responsible_discipline,
         ai.due_date_as_written,
         ai.status,
         ai.confirmed_at,
         ai.confirmed_by_actor_id AS author_id,
         da.display_name AS author_display_name
       FROM action_items ai
       JOIN demo_actors da ON da.id = ai.confirmed_by_actor_id
       WHERE ai.resident_id = ?`
    )
    .all(residentId) as unknown as ConferenceActionEntryRow[];
  for (const action of actionRows) {
    if (discipline && action.responsible_discipline !== discipline) continue;
    entries.push({
      id: action.id,
      captureId: action.conference_id,
      sourceType: 'conference',
      conferenceId: action.conference_id,
      actionItemStatus: action.status,
      entryType: 'action_item',
      category: 'conference_action',
      originalWording: action.action_as_written,
      valueAsWritten: null,
      unitAsWritten: null,
      observedDateAsWritten: action.due_date_as_written,
      discipline: action.responsible_discipline,
      authorId: action.author_id,
      authorDisplayName: action.author_display_name,
      confirmedAt: action.confirmed_at,
      confidence: 'high',
      sourcePage: null,
      sourceBlockIds: [],
      sourceStartSeconds: null,
      sourceEndSeconds: null,
    });
  }

  entries.sort(
    (left, right) =>
      right.confirmedAt.localeCompare(left.confirmedAt) || left.id.localeCompare(right.id)
  );
  return ResidentCaseFileSchema.parse({
    residentId,
    refreshedAt: entries[0]?.confirmedAt ?? null,
    entries,
  });
}
