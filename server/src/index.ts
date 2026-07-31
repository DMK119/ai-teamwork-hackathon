import 'dotenv/config';

import { createApp } from './app';
import { loadConfig } from './config';
import { createDatabase } from './db';

const config = loadConfig();
const database = createDatabase(config.databasePath);
const app = createApp({ database, config });

const server = app.listen(config.port, () => {
  console.log(`Care Circle server listening on http://localhost:${config.port}`);
  console.log(
    config.mistralApiKey
      ? 'Mistral API key detected; live calls can be enabled by the relevant workflow.'
      : 'No Mistral API key detected; only fixture-backed workflows are available.'
  );
});

function shutdown(): void {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
