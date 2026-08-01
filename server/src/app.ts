import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import cors from 'cors';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';

import type { AppConfig } from './config';
import { SCHEMA_VERSION } from './db/schema';
import { sendApiError } from './http/errors';
import { createActorsRouter } from './routes/actors';
import {
  createBriefingPacksRouter,
  createResidentBriefingPacksRouter,
} from './routes/briefingPacks';
import { createDocumentsRouter } from './routes/documents';
import {
  createClinicalConversationsRouter,
  createResidentClinicalConversationsRouter,
} from './routes/clinicalConversations';
import {
  createReconciliationFlagsRouter,
  createReconciliationRouter,
} from './routes/reconciliation';
import { createResidentsRouter } from './routes/residents';
import type { ReconciliationExplanationGenerator } from './services/reconciliation';
import type { ClinicalAnswerGenerator } from './services/clinicalAgent';
import type { BriefingAiSummaryGenerator } from './services/briefingPack';
import type { TranslationNarrativeGenerator } from './services/translation';

export interface AppDependencies {
  database: DatabaseSync;
  config: AppConfig;
  now?: () => Date;
  translationGenerator?: TranslationNarrativeGenerator;
  reconciliationExplanationGenerator?: ReconciliationExplanationGenerator;
  clinicalAnswerGenerator?: ClinicalAnswerGenerator;
  briefingAiSummaryGenerator?: BriefingAiSummaryGenerator;
}

export function createApp({
  database,
  config,
  now = () => new Date(),
  translationGenerator,
  reconciliationExplanationGenerator,
  clinicalAnswerGenerator,
  briefingAiSummaryGenerator,
}: AppDependencies): Express {
  fs.mkdirSync(config.storagePath, { recursive: true });

  const app = express();
  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use('/uploads', express.static(path.resolve(config.storagePath)));

  app.get('/health', (_request, response) => {
    response.json({
      ok: true,
      service: 'care-circle-translator',
      fixtureMode: config.fixtureMode,
      mistralConfigured: Boolean(config.mistralApiKey),
      schemaVersion: SCHEMA_VERSION,
    });
  });

  app.use('/api/demo-actors', createActorsRouter(database));
  app.use('/api/residents', createResidentsRouter(database));
  app.use('/api/residents', createResidentClinicalConversationsRouter(database, now));
  app.use(
    '/api/conversations',
    createClinicalConversationsRouter(database, config, now, clinicalAnswerGenerator)
  );
  app.use(
    '/api/residents',
    createResidentBriefingPacksRouter(database, config, now, briefingAiSummaryGenerator)
  );
  app.use(
    '/api/residents',
    createReconciliationRouter(
      database,
      config,
      now,
      reconciliationExplanationGenerator
    )
  );
  app.use('/api/reconciliation-flags', createReconciliationFlagsRouter(database, now));
  app.use('/api/briefing-packs', createBriefingPacksRouter(database, config));
  app.use(
    '/api/captures',
    createDocumentsRouter(database, config, now, translationGenerator)
  );
  app.use(
    '/api/documents',
    createDocumentsRouter(database, config, now, translationGenerator)
  );

  app.use((_request, response) =>
    sendApiError(response, {
      status: 404,
      code: 'ROUTE_NOT_FOUND',
      message: 'The requested endpoint does not exist.',
    })
  );

  app.use(
    (
      error: unknown,
      _request: Request,
      response: Response,
      next: NextFunction
    ) => {
      console.error('[api] unexpected failure', error);
      if (response.headersSent) {
        return next(error);
      }
      return sendApiError(response, {
        status: 500,
        code: 'INTERNAL_ERROR',
        message: 'The request could not be completed.',
        retryable: true,
      });
    }
  );

  return app;
}
