import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';
import multer from 'multer';
import { v4 as uuid } from 'uuid';
import { z } from 'zod';

import type { AppConfig } from '../config';
import {
  ClaimSetSchema,
  ConfirmDraftRequestSchema,
  ConfirmedDocumentSchema,
  DocumentDraftSchema,
  DocumentMetadataSchema,
  IngestDocumentFieldsSchema,
  ObservationClaimSchema,
  ProvenanceSchema,
  TranslationContentSchema,
  TranslationRecordSchema,
  TranslationRequestSchema,
  TranscriptSegmentSchema,
  UncertainSpanSchema,
  type ClaimSet,
  type ConfirmedDocument,
  type DocumentDraft,
  type ObservationClaim,
  type TranslationRecord,
} from '../contracts';
import { requireDemoActor, requireResidentAccess } from '../http/demoAccess';
import { sendApiError } from '../http/errors';
import {
  MAX_UPLOAD_BYTES,
  MAX_AUDIO_BYTES,
  MAX_AUDIO_SECONDS,
  UploadValidationError,
  validateUpload,
} from '../lib/uploadValidation';
import { DocumentProcessingError, processDocument } from '../services/documentProcessor';
import {
  generateTranslation,
  TranslationGenerationError,
  type TranslationNarrativeGenerator,
} from '../services/translation';

interface DocumentDraftRow {
  id: string;
  resident_id: string;
  created_by_actor_id: string;
  discipline: DocumentDraft['discipline'];
  capture_kind: DocumentDraft['captureKind'];
  capture_context: DocumentDraft['captureContext'];
  media_duration_seconds: number | null;
  transcript_segments_json: string;
  processing_status: 'processing' | 'ready' | 'error';
  document_type: string;
  provider_as_written: string | null;
  specialty_as_written: string | null;
  document_date_as_written: string | null;
  original_filename: string;
  mime_type: string;
  source_file_url: string;
  raw_text: string;
  extraction_confidence: 'high' | 'medium' | 'low' | 'uncertain';
  uncertain_spans_json: string;
  provenance_json: string;
  proposed_claims_json: string;
  proposed_observations_json: string;
  processing_error: string | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

interface DocumentRow {
  id: string;
  resident_id: string;
  created_by_actor_id: string;
  confirmed_by_actor_id: string;
  discipline: ConfirmedDocument['discipline'];
  capture_kind: ConfirmedDocument['captureKind'];
  capture_context: ConfirmedDocument['captureContext'];
  media_duration_seconds: number | null;
  transcript_segments_json: string;
  document_type: string;
  provider_as_written: string | null;
  specialty_as_written: string | null;
  document_date_as_written: string | null;
  original_filename: string;
  mime_type: string;
  source_file_url: string;
  raw_text: string;
  extraction_confidence: 'high' | 'medium' | 'low' | 'uncertain';
  provenance_json: string;
  revision: number;
  confirmed_at: string;
  created_at: string;
  updated_at: string;
}

interface TranslationRow {
  id: string;
  document_id: string;
  language: 'en' | 'zh-CN';
  document_revision: number;
  output_json: string;
  model: string;
  readability_grade: number | null;
  created_at: string;
}

const DRAFT_SELECT = `
  SELECT
    id, resident_id, created_by_actor_id, discipline, capture_kind, capture_context,
    media_duration_seconds, transcript_segments_json, processing_status, document_type, provider_as_written,
    specialty_as_written, document_date_as_written, original_filename,
    mime_type, source_file_url, raw_text, extraction_confidence,
    uncertain_spans_json, provenance_json, proposed_claims_json,
    proposed_observations_json,
    processing_error, expires_at, created_at, updated_at
  FROM document_drafts
`;

const DOCUMENT_SELECT = `
  SELECT
    id, resident_id, created_by_actor_id, confirmed_by_actor_id, discipline,
    capture_kind, capture_context, media_duration_seconds, transcript_segments_json,
    document_type, provider_as_written, specialty_as_written,
    document_date_as_written, original_filename, mime_type, source_file_url,
    raw_text, extraction_confidence, provenance_json, revision, confirmed_at,
    created_at, updated_at
  FROM documents
`;

function parseJson<T>(json: string, schema: z.ZodType<T>): T {
  return schema.parse(JSON.parse(json));
}

function mapDraft(row: DocumentDraftRow): DocumentDraft {
  return DocumentDraftSchema.parse({
    id: row.id,
    residentId: row.resident_id,
    createdByActorId: row.created_by_actor_id,
    discipline: row.discipline,
    captureKind: row.capture_kind,
    captureContext: row.capture_context,
    mediaDurationSeconds: row.media_duration_seconds,
    transcriptSegments: parseJson(
      row.transcript_segments_json,
      z.array(TranscriptSegmentSchema)
    ),
    processingStatus: row.processing_status,
    documentType: row.document_type,
    providerAsWritten: row.provider_as_written,
    specialtyAsWritten: row.specialty_as_written,
    documentDateAsWritten: row.document_date_as_written,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sourceFileUrl: row.source_file_url,
    rawText: row.raw_text,
    extractionConfidence: row.extraction_confidence,
    uncertainSpans: parseJson(row.uncertain_spans_json, z.array(UncertainSpanSchema)),
    provenance: parseJson(row.provenance_json, z.array(ProvenanceSchema)),
    proposedClaims: parseJson(row.proposed_claims_json, ClaimSetSchema),
    proposedObservations: parseJson(
      row.proposed_observations_json,
      z.array(ObservationClaimSchema)
    ),
    processingError: row.processing_error,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function loadClaims(database: DatabaseSync, documentId: string): ClaimSet {
  const medications = database
    .prepare(
      `SELECT
        id,
        name_as_written AS nameAsWritten,
        normalized_name AS normalizedName,
        dose_as_written AS doseAsWritten,
        route_as_written AS routeAsWritten,
        frequency_as_written AS frequencyAsWritten,
        timing_as_written AS timingAsWritten,
        food_instruction_as_written AS foodInstructionAsWritten,
        status,
        indication_as_written AS indicationAsWritten,
        prescriber_as_written AS prescriberAsWritten,
        confidence,
        source_page AS sourcePage,
        source_block_ids_json AS sourceBlockIdsJson
       FROM medication_claims
       WHERE document_id = ?
       ORDER BY id`
    )
    .all(documentId)
    .map((row) => {
      const value = row as Record<string, unknown> & { sourceBlockIdsJson: string };
      const { sourceBlockIdsJson, ...claim } = value;
      return { ...claim, sourceBlockIds: JSON.parse(sourceBlockIdsJson) };
    });

  const instructions = database
    .prepare(
      `SELECT
        id,
        instruction_as_written AS instructionAsWritten,
        category,
        state,
        due_date_as_written AS dueDateAsWritten,
        due_date_iso AS dueDateIso,
        responsible_party_as_written AS responsiblePartyAsWritten,
        confidence,
        source_page AS sourcePage,
        source_block_ids_json AS sourceBlockIdsJson
       FROM care_instruction_claims
       WHERE document_id = ?
       ORDER BY id`
    )
    .all(documentId)
    .map((row) => {
      const value = row as Record<string, unknown> & { sourceBlockIdsJson: string };
      const { sourceBlockIdsJson, ...claim } = value;
      return { ...claim, sourceBlockIds: JSON.parse(sourceBlockIdsJson) };
    });

  const labResults = database
    .prepare(
      `SELECT
        id,
        test_name_as_written AS testNameAsWritten,
        value_as_written AS valueAsWritten,
        unit_as_written AS unitAsWritten,
        reference_range_as_written AS referenceRangeAsWritten,
        collection_date_as_written AS collectionDateAsWritten,
        confidence,
        source_page AS sourcePage,
        source_block_ids_json AS sourceBlockIdsJson
       FROM lab_result_claims
       WHERE document_id = ?
       ORDER BY id`
    )
    .all(documentId)
    .map((row) => {
      const value = row as Record<string, unknown> & { sourceBlockIdsJson: string };
      const { sourceBlockIdsJson, ...claim } = value;
      return { ...claim, sourceBlockIds: JSON.parse(sourceBlockIdsJson) };
    });

  return ClaimSetSchema.parse({ medications, instructions, labResults });
}

function loadObservations(database: DatabaseSync, documentId: string): ObservationClaim[] {
  return (
    database
      .prepare(
        `SELECT
          id,
          category,
          text_as_written AS textAsWritten,
          value_as_written AS valueAsWritten,
          unit_as_written AS unitAsWritten,
          observed_date_as_written AS observedDateAsWritten,
          confidence,
          source_page AS sourcePage,
          source_block_ids_json AS sourceBlockIdsJson
         FROM observation_claims
         WHERE document_id = ?
         ORDER BY id`
      )
      .all(documentId) as Array<Record<string, unknown> & { sourceBlockIdsJson: string }>
  ).map(({ sourceBlockIdsJson, ...claim }) =>
    ObservationClaimSchema.parse({
      ...claim,
      sourceBlockIds: JSON.parse(sourceBlockIdsJson),
    })
  );
}

function mapDocument(database: DatabaseSync, row: DocumentRow): ConfirmedDocument {
  return ConfirmedDocumentSchema.parse({
    id: row.id,
    residentId: row.resident_id,
    createdByActorId: row.created_by_actor_id,
    confirmedByActorId: row.confirmed_by_actor_id,
    discipline: row.discipline,
    captureKind: row.capture_kind,
    captureContext: row.capture_context,
    mediaDurationSeconds: row.media_duration_seconds,
    transcriptSegments: parseJson(
      row.transcript_segments_json,
      z.array(TranscriptSegmentSchema)
    ),
    documentType: row.document_type,
    providerAsWritten: row.provider_as_written,
    specialtyAsWritten: row.specialty_as_written,
    documentDateAsWritten: row.document_date_as_written,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sourceFileUrl: row.source_file_url,
    rawText: row.raw_text,
    extractionConfidence: row.extraction_confidence,
    provenance: parseJson(row.provenance_json, z.array(ProvenanceSchema)),
    revision: row.revision,
    confirmedAt: row.confirmed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    claims: loadClaims(database, row.id),
    observations: loadObservations(database, row.id),
  });
}

function mapTranslation(row: TranslationRow, cached: boolean): TranslationRecord {
  return TranslationRecordSchema.parse({
    id: row.id,
    documentId: row.document_id,
    language: row.language,
    documentRevision: row.document_revision,
    content: parseJson(row.output_json, TranslationContentSchema),
    model: row.model,
    readabilityGrade: row.readability_grade,
    createdAt: row.created_at,
    cached,
  });
}

export function getConfirmedDocuments(
  database: DatabaseSync,
  residentId: string
): ConfirmedDocument[] {
  const rows = database
    .prepare(`${DOCUMENT_SELECT} WHERE resident_id = ? ORDER BY confirmed_at DESC, id`)
    .all(residentId) as unknown as DocumentRow[];
  return rows.map((row) => mapDocument(database, row));
}

export function getConfirmedDocument(
  database: DatabaseSync,
  documentId: string
): ConfirmedDocument | null {
  const row = database
    .prepare(`${DOCUMENT_SELECT} WHERE id = ?`)
    .get(documentId) as unknown as DocumentRow | undefined;
  return row ? mapDocument(database, row) : null;
}

function storageUrl(relativePath: string): string {
  return `/uploads/${relativePath.split(path.sep).map(encodeURIComponent).join('/')}`;
}

function sourcePathFromUrl(storagePath: string, sourceFileUrl: string): string {
  const decodedRelativePath = decodeURIComponent(sourceFileUrl.replace(/^\/uploads\//, ''));
  const root = path.resolve(storagePath);
  const candidate = path.resolve(root, decodedRelativePath);
  if (!candidate.startsWith(`${root}${path.sep}`)) {
    throw new Error('Stored source path escaped the upload directory.');
  }
  return candidate;
}

function removeDraftFiles(storagePath: string, draftId: string): void {
  fs.rmSync(path.join(storagePath, 'drafts', draftId), { recursive: true, force: true });
}

function cleanupExpiredDrafts(database: DatabaseSync, storagePath: string, now: Date): void {
  const expired = database
    .prepare('SELECT id FROM document_drafts WHERE expires_at <= ?')
    .all(now.toISOString()) as Array<{ id: string }>;
  for (const draft of expired) {
    removeDraftFiles(storagePath, draft.id);
  }
  database.prepare('DELETE FROM document_drafts WHERE expires_at <= ?').run(now.toISOString());
}

function nullableText(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? null : value ?? null;
}

function valueAtPath(root: Record<string, unknown>, fieldPath: string): unknown {
  const segments = fieldPath.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let value: unknown = root;
  for (const segment of segments) {
    if (value === null || typeof value !== 'object') return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}

function validateResolvedUncertainties(
  draft: DocumentDraft,
  correctedRawText: string,
  claims: ClaimSet,
  observations: ObservationClaim[],
  resolutions: Array<{ fieldPath: string; correctedValue: string }>
): boolean {
  return draft.uncertainSpans
    .filter((span) => !span.resolved)
    .every((span) => {
      const resolution = resolutions.find((item) => item.fieldPath === span.fieldPath);
      if (!resolution) return false;
      const currentValue =
        span.fieldPath === 'rawText'
          ? correctedRawText
          : valueAtPath({ ...claims, observations }, span.fieldPath);
      return (
        currentValue === resolution.correctedValue &&
        resolution.correctedValue !== span.textAsRead &&
        !resolution.correctedValue.includes('?')
      );
    });
}

function insertClaims(database: DatabaseSync, documentId: string, claims: ClaimSet): void {
  const insertMedication = database.prepare(
    `INSERT INTO medication_claims (
      id, document_id, name_as_written, normalized_name, dose_as_written,
      route_as_written, frequency_as_written, timing_as_written,
      food_instruction_as_written, status, indication_as_written,
      prescriber_as_written, confidence, source_page, source_block_ids_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const claim of claims.medications) {
    insertMedication.run(
      claim.id,
      documentId,
      claim.nameAsWritten,
      claim.normalizedName,
      claim.doseAsWritten,
      claim.routeAsWritten,
      claim.frequencyAsWritten,
      claim.timingAsWritten,
      claim.foodInstructionAsWritten,
      claim.status,
      claim.indicationAsWritten,
      claim.prescriberAsWritten,
      claim.confidence,
      claim.sourcePage,
      JSON.stringify(claim.sourceBlockIds)
    );
  }

  const insertInstruction = database.prepare(
    `INSERT INTO care_instruction_claims (
      id, document_id, instruction_as_written, category, state,
      due_date_as_written, due_date_iso, responsible_party_as_written,
      confidence, source_page, source_block_ids_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const claim of claims.instructions) {
    insertInstruction.run(
      claim.id,
      documentId,
      claim.instructionAsWritten,
      claim.category,
      claim.state,
      claim.dueDateAsWritten,
      claim.dueDateIso,
      claim.responsiblePartyAsWritten,
      claim.confidence,
      claim.sourcePage,
      JSON.stringify(claim.sourceBlockIds)
    );
  }

  const insertLabResult = database.prepare(
    `INSERT INTO lab_result_claims (
      id, document_id, test_name_as_written, value_as_written,
      unit_as_written, reference_range_as_written, collection_date_as_written,
      confidence, source_page, source_block_ids_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const claim of claims.labResults) {
    insertLabResult.run(
      claim.id,
      documentId,
      claim.testNameAsWritten,
      claim.valueAsWritten,
      claim.unitAsWritten,
      claim.referenceRangeAsWritten,
      claim.collectionDateAsWritten,
      claim.confidence,
      claim.sourcePage,
      JSON.stringify(claim.sourceBlockIds)
    );
  }
}

function insertObservations(
  database: DatabaseSync,
  documentId: string,
  observations: ObservationClaim[]
): void {
  const insert = database.prepare(
    `INSERT INTO observation_claims (
      id, document_id, category, text_as_written, value_as_written,
      unit_as_written, observed_date_as_written, confidence,
      source_page, source_block_ids_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const observation of observations) {
    insert.run(
      observation.id,
      documentId,
      observation.category,
      observation.textAsWritten,
      observation.valueAsWritten,
      observation.unitAsWritten,
      observation.observedDateAsWritten,
      observation.confidence,
      observation.sourcePage,
      JSON.stringify(observation.sourceBlockIds)
    );
  }
}

export function createDocumentsRouter(
  database: DatabaseSync,
  config: AppConfig,
  now: () => Date,
  translationGenerator?: TranslationNarrativeGenerator
): Router {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { files: 1, fileSize: MAX_UPLOAD_BYTES },
  });

  router.post('/ingest', (request, response) => {
    upload.single('file')(request, response, (uploadError) => {
      void (async () => {
      if (uploadError instanceof multer.MulterError && uploadError.code === 'LIMIT_FILE_SIZE') {
        return sendApiError(response, {
          status: 413,
          code: 'FILE_TOO_LARGE',
          message: 'Choose a file no larger than 25 MB.',
        });
      }
      if (uploadError) {
        return sendApiError(response, {
          status: 400,
          code: 'UPLOAD_INVALID',
          message: 'The file upload could not be read.',
        });
      }
      const parsedFields = IngestDocumentFieldsSchema.safeParse({
        residentId: request.body.residentId,
        captureKind:
          request.body.captureKind ??
          (request.file?.mimetype.startsWith('image/') ? 'photo' : 'document'),
        captureContext:
          request.body.captureContext ??
          (request.file?.mimetype.startsWith('image/')
            ? 'medication_chart'
            : 'care_document'),
        mediaDurationSeconds: nullableText(request.body.mediaDurationSeconds),
        typedText: nullableText(request.body.typedText),
        documentType: request.body.documentType,
        providerAsWritten: nullableText(request.body.providerAsWritten),
        specialtyAsWritten: nullableText(request.body.specialtyAsWritten),
        documentDateAsWritten: nullableText(request.body.documentDateAsWritten),
      });
      if (!parsedFields.success) {
        return sendApiError(response, {
          status: 400,
          code: 'INVALID_CAPTURE_METADATA',
          message: 'Check the resident, capture type, source details, and duration.',
        });
      }

      const actor = requireDemoActor(database, request, response);
      if (!actor) return;
      if (!requireResidentAccess(database, actor.id, parsedFields.data.residentId, response)) return;

      let captureBuffer: Buffer;
      let originalFilename: string;
      let mimeType: string;
      let safeFilename: string;
      if (parsedFields.data.captureKind === 'typed') {
        if (request.file || !parsedFields.data.typedText) {
          return sendApiError(response, {
            status: 400,
            code: 'TYPED_OBSERVATION_INVALID',
            message: 'Type an observation without attaching a file.',
          });
        }
        captureBuffer = Buffer.from(parsedFields.data.typedText, 'utf8');
        originalFilename = 'typed-observation.txt';
        mimeType = 'text/plain';
        safeFilename = originalFilename;
      } else {
        if (!request.file) {
          return sendApiError(response, {
            status: 400,
            code: 'FILE_REQUIRED',
            message: 'Choose a photo, PDF, DOCX, or short audio file.',
          });
        }
        if (
          parsedFields.data.captureKind === 'voice' &&
          (request.file.size > MAX_AUDIO_BYTES ||
            parsedFields.data.mediaDurationSeconds === null ||
            parsedFields.data.mediaDurationSeconds > MAX_AUDIO_SECONDS)
        ) {
          return sendApiError(response, {
            status: 413,
            code: 'AUDIO_LIMIT_EXCEEDED',
            message: 'Voice memos must be no longer than 60 seconds and no larger than 10 MB.',
          });
        }
        try {
          const validatedUpload = validateUpload({
            originalFilename: request.file.originalname,
            mimeType: request.file.mimetype,
            buffer: request.file.buffer,
            captureKind: parsedFields.data.captureKind,
          });
          captureBuffer = request.file.buffer;
          originalFilename = request.file.originalname;
          mimeType = validatedUpload.mimeType;
          safeFilename = validatedUpload.safeFilename;
        } catch (error) {
          if (error instanceof UploadValidationError) {
            return sendApiError(response, {
              status: 415,
              code: error.code,
              message: error.message,
            });
          }
          throw error;
        }
      }

      const currentTime = now();
      cleanupExpiredDrafts(database, config.storagePath, currentTime);
      const draftId = uuid();
      const relativeFilePath = path.join('drafts', draftId, safeFilename);
      const draftFilePath = path.join(config.storagePath, relativeFilePath);
      fs.mkdirSync(path.dirname(draftFilePath), { recursive: true });
      fs.writeFileSync(draftFilePath, captureBuffer, { flag: 'wx' });

      const expiresAt = new Date(currentTime.getTime() + 24 * 60 * 60 * 1000).toISOString();
      const timestamp = currentTime.toISOString();
      database
        .prepare(
          `INSERT INTO document_drafts (
            id, resident_id, created_by_actor_id, discipline,
            capture_kind, capture_context, media_duration_seconds, transcript_segments_json,
            processing_status, document_type, provider_as_written,
            specialty_as_written, document_date_as_written, original_filename,
            mime_type, source_file_url, extraction_confidence, expires_at,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', 'processing', ?, ?, ?, ?, ?, ?, ?, 'medium', ?, ?, ?)`
        )
        .run(
          draftId,
          parsedFields.data.residentId,
          actor.id,
          actor.discipline,
          parsedFields.data.captureKind,
          parsedFields.data.captureContext,
          parsedFields.data.mediaDurationSeconds,
          parsedFields.data.documentType,
          parsedFields.data.providerAsWritten,
          parsedFields.data.specialtyAsWritten,
          parsedFields.data.documentDateAsWritten,
          originalFilename,
          mimeType,
          storageUrl(relativeFilePath),
          expiresAt,
          timestamp,
          timestamp
        );

      try {
        const processed = await processDocument({
          config,
          buffer: captureBuffer,
          mimeType,
          documentType: parsedFields.data.documentType,
          draftId,
          captureKind: parsedFields.data.captureKind,
          captureContext: parsedFields.data.captureContext,
          originalFilename,
          typedText: parsedFields.data.typedText,
        });
        database
          .prepare(
            `UPDATE document_drafts
             SET processing_status = 'ready',
                 raw_text = ?,
                 extraction_confidence = ?,
                 uncertain_spans_json = ?,
                 provenance_json = ?,
                 transcript_segments_json = ?,
                 proposed_claims_json = ?,
                 proposed_observations_json = ?,
                 processing_error = NULL,
                 updated_at = ?
             WHERE id = ?`
          )
          .run(
            processed.rawText,
            processed.extractionConfidence,
            JSON.stringify(processed.uncertainSpans),
            JSON.stringify(processed.provenance),
            JSON.stringify(processed.transcriptSegments),
            JSON.stringify(processed.claims),
            JSON.stringify(processed.observations),
            now().toISOString(),
            draftId
          );

        const draftRow = database
          .prepare(`${DRAFT_SELECT} WHERE id = ?`)
          .get(draftId) as unknown as DocumentDraftRow;
        return response.status(201).json({ draft: mapDraft(draftRow) });
      } catch (error) {
        const message =
          error instanceof DocumentProcessingError
            ? error.message
            : 'The document could not be processed.';
        database
          .prepare(
            `UPDATE document_drafts
             SET processing_status = 'error', processing_error = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(message, now().toISOString(), draftId);
        response.setHeader('Location', `/api/captures/drafts/${draftId}`);
        return sendApiError(response, {
          status: 503,
          code: 'CAPTURE_PROCESSING_FAILED',
          message: 'The source was saved as a draft, but processing failed. It is safe to retry.',
          retryable: true,
        });
      }
      })().catch((error: unknown) => {
        console.error('[capture-ingest] unexpected failure', error);
        if (!response.headersSent) {
          sendApiError(response, {
            status: 500,
            code: 'INGESTION_FAILED',
            message: 'The capture could not be saved. Nothing was added to the resident record.',
            retryable: true,
          });
        }
      });
    });
  });

  router.get('/drafts/:draftId', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    cleanupExpiredDrafts(database, config.storagePath, now());
    const row = database
      .prepare(`${DRAFT_SELECT} WHERE id = ?`)
      .get(request.params.draftId) as unknown as DocumentDraftRow | undefined;
    if (!row) {
      return sendApiError(response, {
        status: 404,
        code: 'DRAFT_NOT_FOUND',
        message: 'Document draft not found or expired.',
      });
    }
    if (!requireResidentAccess(database, actor.id, row.resident_id, response)) return;
    return response.json({ draft: mapDraft(row) });
  });

  router.delete('/drafts/:draftId', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const existing = database
      .prepare('SELECT id, resident_id FROM document_drafts WHERE id = ?')
      .get(request.params.draftId) as { id: string; resident_id: string } | undefined;
    if (!existing) {
      return sendApiError(response, {
        status: 404,
        code: 'DRAFT_NOT_FOUND',
        message: 'Document draft not found or expired.',
      });
    }
    if (!requireResidentAccess(database, actor.id, existing.resident_id, response)) return;
    removeDraftFiles(config.storagePath, request.params.draftId);
    database.prepare('DELETE FROM document_drafts WHERE id = ?').run(request.params.draftId);
    return response.status(204).send();
  });

  router.post('/drafts/:draftId/confirm', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    cleanupExpiredDrafts(database, config.storagePath, now());
    const row = database
      .prepare(`${DRAFT_SELECT} WHERE id = ?`)
      .get(request.params.draftId) as unknown as DocumentDraftRow | undefined;
    if (!row) {
      return sendApiError(response, {
        status: 404,
        code: 'DRAFT_NOT_FOUND',
        message: 'Document draft not found or expired.',
      });
    }
    if (!requireResidentAccess(database, actor.id, row.resident_id, response)) return;
    const draft = mapDraft(row);
    if (draft.processingStatus !== 'ready') {
      return sendApiError(response, {
        status: 409,
        code: 'DRAFT_NOT_READY',
        message: 'This draft must finish processing successfully before confirmation.',
        retryable: draft.processingStatus === 'error',
      });
    }

    const parsedBody = ConfirmDraftRequestSchema.safeParse({
      ...request.body,
      correctedRawText: request.body.correctedRawText ?? draft.rawText,
      observations: request.body.observations ?? draft.proposedObservations,
    });
    if (!parsedBody.success) {
      return sendApiError(response, {
        status: 400,
        code: 'INVALID_CONFIRMATION',
        message: 'Check the document details and extracted fields before confirming.',
      });
    }
    if (
      !validateResolvedUncertainties(
        draft,
        parsedBody.data.correctedRawText,
        parsedBody.data.claims,
        parsedBody.data.observations,
        parsedBody.data.resolvedUncertainties
      )
    ) {
      return sendApiError(response, {
        status: 422,
        code: 'UNCERTAIN_FIELDS_UNRESOLVED',
        message: 'Correct every unclear field using the source before confirming.',
      });
    }

    const documentId = uuid();
    const timestamp = now().toISOString();
    const originalSourcePath = sourcePathFromUrl(config.storagePath, draft.sourceFileUrl);
    const confirmedDirectory = path.join(config.storagePath, 'confirmed', documentId);
    const confirmedSourcePath = path.join(confirmedDirectory, path.basename(originalSourcePath));
    const confirmedRelativePath = path.relative(config.storagePath, confirmedSourcePath);
    let fileMoved = false;

    try {
      fs.mkdirSync(confirmedDirectory, { recursive: true });
      database.exec('BEGIN IMMEDIATE');
      database
        .prepare(
          `INSERT INTO documents (
            id, resident_id, created_by_actor_id, confirmed_by_actor_id, discipline,
            capture_kind, capture_context, media_duration_seconds, transcript_segments_json,
            document_type, provider_as_written, specialty_as_written,
            document_date_as_written, original_filename, mime_type, source_file_url,
            raw_text, extraction_confidence, provenance_json, revision,
            confirmed_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .run(
          documentId,
          draft.residentId,
          draft.createdByActorId,
          actor.id,
          draft.discipline,
          draft.captureKind,
          draft.captureContext,
          draft.mediaDurationSeconds,
          JSON.stringify(draft.transcriptSegments),
          parsedBody.data.metadata.documentType,
          parsedBody.data.metadata.providerAsWritten,
          parsedBody.data.metadata.specialtyAsWritten,
          parsedBody.data.metadata.documentDateAsWritten,
          draft.originalFilename,
          draft.mimeType,
          storageUrl(confirmedRelativePath),
          parsedBody.data.correctedRawText,
          draft.extractionConfidence,
          JSON.stringify(draft.provenance),
          timestamp,
          timestamp,
          timestamp
        );
      insertClaims(database, documentId, parsedBody.data.claims);
      const correctedTranscript = draft.uncertainSpans.some(
        (span) => span.fieldPath === 'rawText'
      );
      insertObservations(
        database,
        documentId,
        parsedBody.data.observations.map((observation) =>
          correctedTranscript && observation.textAsWritten === draft.rawText
            ? {
                ...observation,
                textAsWritten: parsedBody.data.correctedRawText,
                valueAsWritten: null,
                confidence: 'high',
              }
            : observation
        )
      );
      database
        .prepare(
          `INSERT INTO activity_log (id, resident_id, actor_id, action, target_id, created_at)
           VALUES (?, ?, ?, 'capture_confirmed', ?, ?)`
        )
        .run(uuid(), draft.residentId, actor.id, documentId, timestamp);
      database.prepare('DELETE FROM document_drafts WHERE id = ?').run(draft.id);
      database
        .prepare('UPDATE residents SET updated_at = ? WHERE id = ?')
        .run(timestamp, draft.residentId);

      fs.renameSync(originalSourcePath, confirmedSourcePath);
      fileMoved = true;
      database.exec('COMMIT');
    } catch (error) {
      try {
        database.exec('ROLLBACK');
      } catch {
        // The transaction may already have failed before it opened.
      }
      if (fileMoved && fs.existsSync(confirmedSourcePath)) {
        fs.mkdirSync(path.dirname(originalSourcePath), { recursive: true });
        fs.renameSync(confirmedSourcePath, originalSourcePath);
      }
      fs.rmSync(confirmedDirectory, { recursive: true, force: true });
      return sendApiError(response, {
        status: 500,
        code: 'CONFIRMATION_FAILED',
        message: 'Nothing was confirmed. Review the draft and try again.',
        retryable: true,
      });
    }
    try {
      fs.rmSync(path.dirname(originalSourcePath), { recursive: true, force: true });
    } catch (error) {
      console.warn('[document-confirm] confirmed document but could not remove empty draft directory', error);
    }

    const confirmedRow = database
      .prepare(`${DOCUMENT_SELECT} WHERE id = ?`)
      .get(documentId) as unknown as DocumentRow;
    return response.status(201).json({ document: mapDocument(database, confirmedRow) });
  });

  router.post('/:documentId/translate', async (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const parsedBody = TranslationRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return sendApiError(response, {
        status: 400,
        code: 'INVALID_TRANSLATION_REQUEST',
        message: 'Choose English or Simplified Chinese.',
      });
    }

    const document = getConfirmedDocument(database, request.params.documentId);
    if (!document) {
      return sendApiError(response, {
        status: 404,
        code: 'DOCUMENT_NOT_FOUND',
        message: 'Confirmed document not found.',
      });
    }
    if (!requireResidentAccess(database, actor.id, document.residentId, response)) return;

    const findCached = () =>
      database
        .prepare(
          `SELECT
            id, document_id, language, document_revision, output_json,
            model, readability_grade, created_at
           FROM translations
           WHERE document_id = ? AND language = ? AND document_revision = ?`
        )
        .get(
          document.id,
          parsedBody.data.language,
          document.revision
        ) as unknown as TranslationRow | undefined;
    const cached = findCached();
    if (cached) {
      return response.json({ translation: mapTranslation(cached, true) });
    }

    try {
      const generated = await generateTranslation({
        config,
        document,
        language: parsedBody.data.language,
        generator: translationGenerator,
      });
      const translationId = uuid();
      const createdAt = now().toISOString();
      database
        .prepare(
          `INSERT INTO translations (
            id, document_id, language, document_revision, output_json,
            model, readability_grade, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          translationId,
          document.id,
          parsedBody.data.language,
          document.revision,
          JSON.stringify(generated.content),
          generated.model,
          generated.readabilityGrade,
          createdAt
        );
      const created = findCached();
      if (!created) throw new Error('Translation cache row was not created.');
      return response.status(201).json({ translation: mapTranslation(created, false) });
    } catch (error) {
      if (!(error instanceof TranslationGenerationError)) {
        console.error(
          '[document-translation] generation failed',
          error instanceof Error ? error.name : 'unknown error'
        );
      }
      return sendApiError(response, {
        status: 503,
        code: 'TRANSLATION_FAILED',
        message: 'The explanation could not be created safely. It is safe to retry.',
        retryable: true,
      });
    }
  });

  router.get('/:documentId', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const document = getConfirmedDocument(database, request.params.documentId);
    if (!document) {
      return sendApiError(response, {
        status: 404,
        code: 'DOCUMENT_NOT_FOUND',
        message: 'Confirmed document not found.',
      });
    }
    if (!requireResidentAccess(database, actor.id, document.residentId, response)) return;
    return response.json({ document });
  });

  return router;
}
