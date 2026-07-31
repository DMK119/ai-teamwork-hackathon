import 'dotenv/config';

import { loadConfig } from '../config';
import { createDatabase, resetDemoDatabase } from '../db';

const config = loadConfig();
const database = createDatabase(config.databasePath);

try {
  resetDemoDatabase(database);
  console.log(`Care Circle demo database reset: ${config.databasePath}`);
} finally {
  database.close();
}
