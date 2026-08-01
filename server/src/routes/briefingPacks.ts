import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';
import { v4 as uuid } from 'uuid';

import type { AppConfig } from '../config';
import {
  BriefingPackSchema,
  BriefingPackSnapshotSchema,
  type BriefingPack,
} from '../contracts';
import { requireDemoActor, requireResidentAccess } from '../http/demoAccess';
import { sendApiError } from '../http/errors';
import {
  buildBriefingPackSnapshot,
  renderBriefingPackPdf,
  type BriefingAiSummaryGenerator,
} from '../services/briefingPack';
import { buildResidentSummary } from './reconciliation';

interface BriefingPackRow {
  id: string;
  resident_id: string;
  created_by_actor_id: string;
  snapshot_json: string;
  pdf_url: string;
  created_at: string;
}

function mapPack(row: BriefingPackRow): BriefingPack {
  return BriefingPackSchema.parse({
    id: row.id,
    residentId: row.resident_id,
    createdByActorId: row.created_by_actor_id,
    snapshot: BriefingPackSnapshotSchema.parse(JSON.parse(row.snapshot_json)),
    pdfUrl: row.pdf_url,
    createdAt: row.created_at,
  });
}

function findPack(database: DatabaseSync, packId: string): BriefingPackRow | undefined {
  return database
    .prepare(
      `SELECT id, resident_id, created_by_actor_id, snapshot_json, pdf_url, created_at
       FROM briefing_packs
       WHERE id = ?`
    )
    .get(packId) as unknown as BriefingPackRow | undefined;
}

export function createResidentBriefingPacksRouter(
  database: DatabaseSync,
  config: AppConfig,
  now: () => Date,
  aiSummaryGenerator?: BriefingAiSummaryGenerator
): Router {
  const router = Router();

  router.get('/:residentId/briefing-packs', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const { residentId } = request.params;
    if (!requireResidentAccess(database, actor.id, residentId, response)) return;
    const rows = database
      .prepare(
        `SELECT id, resident_id, created_by_actor_id, snapshot_json, pdf_url, created_at
         FROM briefing_packs
         WHERE resident_id = ?
         ORDER BY created_at DESC, rowid DESC`
      )
      .all(residentId) as unknown as BriefingPackRow[];
    return response.json({ briefingPacks: rows.map(mapPack) });
  });

  router.post('/:residentId/briefing-packs', async (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const { residentId } = request.params;
    if (!requireResidentAccess(database, actor.id, residentId, response)) return;
    const summary = buildResidentSummary(database, residentId);
    if (summary.reconciliationStatus !== 'complete') {
      return sendApiError(response, {
        status: 409,
        code: 'CURRENT_RECONCILIATION_REQUIRED',
        message: 'Compare the current confirmed records before generating a briefing pack.',
      });
    }

    const packId = uuid();
    const generatedAt = now();
    const timestamp = generatedAt.toISOString();
    let snapshot;
    try {
      snapshot = await buildBriefingPackSnapshot(
        database,
        residentId,
        generatedAt,
        config,
        aiSummaryGenerator
      );
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'No confirmed captures.') {
        console.error(
          '[briefing-pack] AI summary failed',
          error instanceof Error ? error.message : 'unknown error'
        );
        return sendApiError(response, {
          status: 503,
          code: 'BRIEFING_AI_SUMMARY_FAILED',
          message: 'The AI briefing summary could not be generated safely. It is safe to try again.',
          retryable: true,
        });
      }
      return sendApiError(response, {
        status: 422,
        code: 'BRIEFING_PACK_SOURCE_REQUIRED',
        message: 'Confirm at least one capture before generating a briefing pack.',
      });
    }
    const relativePdfPath = path.join(
      'briefing-packs',
      packId,
      'care-conference-briefing.pdf'
    );
    const outputPath = path.join(config.storagePath, relativePdfPath);
    try {
      renderBriefingPackPdf(snapshot, outputPath);
    } catch (error) {
      console.error(
        '[briefing-pack] PDF render failed',
        error instanceof Error ? error.message : 'unknown error'
      );
      return sendApiError(response, {
        status: 503,
        code: 'BRIEFING_PACK_PDF_FAILED',
        message: 'The briefing pack could not be rendered. It is safe to try again.',
        retryable: true,
      });
    }

    const pdfUrl = `/api/briefing-packs/${packId}/pdf`;
    try {
      database.exec('BEGIN IMMEDIATE');
      database
        .prepare(
          `INSERT INTO briefing_packs (
            id, resident_id, created_by_actor_id, input_document_ids_json,
            reconciliation_run_id, snapshot_json, pdf_url, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          packId,
          residentId,
          actor.id,
          JSON.stringify(snapshot.inputDocumentIds),
          snapshot.reconciliationRunId,
          JSON.stringify(snapshot),
          pdfUrl,
          timestamp
        );
      database
        .prepare(
          `INSERT INTO activity_log (id, resident_id, actor_id, action, target_id, created_at)
           VALUES (?, ?, ?, 'briefing_pack_generated', ?, ?)`
        )
        .run(uuid(), residentId, actor.id, packId, timestamp);
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
      throw error;
    }
    const row = findPack(database, packId);
    if (!row) throw new Error('Saved briefing pack could not be read.');
    return response.status(201).json({ briefingPack: mapPack(row) });
  });

  return router;
}

export function createBriefingPacksRouter(
  database: DatabaseSync,
  config: AppConfig
): Router {
  const router = Router();

  router.get('/:packId', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const row = findPack(database, request.params.packId);
    if (!row) {
      return sendApiError(response, {
        status: 404,
        code: 'BRIEFING_PACK_NOT_FOUND',
        message: 'Briefing pack not found.',
      });
    }
    if (!requireResidentAccess(database, actor.id, row.resident_id, response)) return;
    return response.json({ briefingPack: mapPack(row) });
  });

  router.get('/:packId/pdf', (request, response) => {
    const actor = requireDemoActor(database, request, response);
    if (!actor) return;
    const row = findPack(database, request.params.packId);
    if (!row) {
      return sendApiError(response, {
        status: 404,
        code: 'BRIEFING_PACK_NOT_FOUND',
        message: 'Briefing pack not found.',
      });
    }
    if (!requireResidentAccess(database, actor.id, row.resident_id, response)) return;
    const pdfPath = path.join(
      config.storagePath,
      'briefing-packs',
      row.id,
      'care-conference-briefing.pdf'
    );
    if (!fs.existsSync(pdfPath)) {
      return sendApiError(response, {
        status: 404,
        code: 'BRIEFING_PACK_PDF_NOT_FOUND',
        message: 'The briefing pack PDF is unavailable.',
      });
    }
    response.type('application/pdf');
    response.setHeader(
      'Content-Disposition',
      `inline; filename="care-conference-briefing-${row.id}.pdf"`
    );
    return response.sendFile(pdfPath);
  });

  return router;
}
