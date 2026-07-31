import 'dotenv/config';

import { loadConfig } from '../config';
import { createDatabase, resetDemoDatabase } from '../db';
import { seedFixtureScenarioData } from '../db/fixtureScenarioSeed';

const config = loadConfig();
const database = createDatabase(config.databasePath);

try {
  resetDemoDatabase(database);
  if (config.fixtureMode) {
    seedFixtureScenarioData(database, config.storagePath);
  }
  console.log(`Care Circle demo database reset: ${config.databasePath}`);
} finally {
  database.close();
}
