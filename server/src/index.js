require('dotenv').config();
require('./seed');

const path = require('path');
const express = require('express');
const cors = require('cors');

const mistral = require('./lib/mistral');
const residentsRouter = require('./routes/residents');
const uploadRouter = require('./routes/upload');
const notesRouter = require('./routes/notes');
const reportsRouter = require('./routes/reports');
const agentsRouter = require('./routes/agents');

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
