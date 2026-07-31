import 'dotenv/config';
import './seed';

import path from 'node:path';
import cors from 'cors';
import express from 'express';

import * as mistral from './lib/mistral';
import agentsRouter from './routes/agents';
import notesRouter from './routes/notes';
import reportsRouter from './routes/reports';
import residentsRouter from './routes/residents';
import uploadRouter from './routes/upload';

const app = express();
const PORT = process.env.PORT || 4000;
const STORAGE_PATH = process.env.STORAGE_PATH || './uploads';

app.use(cors());
app.use('/uploads', express.static(path.resolve(STORAGE_PATH)));

app.get('/health', (req, res) => {
  res.json({ ok: true, mistralConfigured: mistral.hasApiKey() });
});

app.use('/api/residents', residentsRouter);
app.use('/api/upload', uploadRouter);
app.use('/api/notes', notesRouter);
app.use('/api/report', reportsRouter);
app.use('/api/agent', agentsRouter);

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
  console.log(
    mistral.hasApiKey()
      ? 'MISTRAL_API_KEY detected - live Mistral calls enabled.'
      : 'No MISTRAL_API_KEY set - running in mock mode (see server/.env.example).'
  );
});
