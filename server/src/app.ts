import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import cors from 'cors';
import express, { type Express } from 'express';

import type { AppConfig } from './config';
import { sendApiError } from './http/errors';
import { createCasesRouter } from './routes/cases';

export interface AppDependencies {
  database: DatabaseSync;
  config: AppConfig;
  now?: () => Date;
}

export function createApp({ database, config }: AppDependencies): Express {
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
      schemaVersion: 1,
    });
  });

  app.use('/api/cases', createCasesRouter(database));

  app.use((_request, response) =>
    sendApiError(response, {
      status: 404,
      code: 'ROUTE_NOT_FOUND',
      message: 'The requested endpoint does not exist.',
    })
  );

  return app;
}
