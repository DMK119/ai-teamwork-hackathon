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
