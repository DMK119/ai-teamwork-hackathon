import 'dotenv/config';

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import axios from 'axios';
import request from 'supertest';
import { z } from 'zod';

import { createApp } from '../app';
import { loadConfig, type AppConfig } from '../config';
import {
  ConfirmedDocumentSchema,
  BriefingPackSchema,
  ClinicalConversationSchema,
  DocumentDraftSchema,
  ReconciliationRunSchema,
  TranslationRecordSchema,
  type CaptureContext,
  type CaptureKind,
  type DocumentType,
} from '../contracts';
import { createDatabase } from '../db';
import { seedFixtureScenarioData } from '../db/fixtureScenarioSeed';
import { fixturePath } from '../services/fixtureDocuments';

const FIXED_NOW = new Date('2026-07-31T12:00:00.000Z');
const ModelCardSchema = z
  .object({
    id: z.string().min(1),
    aliases: z.array(z.string()).optional().default([]),
  })
  .passthrough();
const ModelListSchema = z.union([
  z.array(ModelCardSchema),
  z.object({ data: z.array(ModelCardSchema) }).passthrough(),
]);

type SmokeApp = ReturnType<typeof createApp>;

interface SmokeStep {
  step: string;
  status: 'passed';
  model: string | null;
  durationMs: number;
  evidenceCount: number;
}

function elapsed(startedAt: number): number {
  return Date.now() - startedAt;
}

function reportStep(step: SmokeStep): void {
  console.log(JSON.stringify({ liveSmoke: step }));
}

function responseError(
  label: string,
  response: { status: number; body: unknown },
  expectedStatus: number
): Error {
  const parsed = z
    .object({
      error: z
        .object({
          code: z.string().optional(),
          message: z.string().optional(),
        })
        .optional(),
    })
    .passthrough()
    .safeParse(response.body);
  const code = parsed.success ? parsed.data.error?.code : undefined;
  const message = parsed.success ? parsed.data.error?.message : undefined;
  return new Error(
    `${label} returned ${response.status}, expected ${expectedStatus}${
      code ? ` (${code})` : ''
    }${message ? `: ${message}` : ''}`
  );
}

function expectStatus(
  label: string,
  response: { status: number; body: unknown },
  expectedStatus: number
): void {
  if (response.status !== expectedStatus) {
    throw responseError(label, response, expectedStatus);
  }
}

function wavDurationSeconds(buffer: Buffer): number {
  if (
    buffer.length < 44 ||
    buffer.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buffer.subarray(8, 12).toString('ascii') !== 'WAVE'
  ) {
    throw new Error('The live smoke audio must be a PCM WAV file.');
  }
  const byteRate = buffer.readUInt32LE(28);
  const dataBytes = buffer.readUInt32LE(40);
  if (byteRate <= 0 || dataBytes <= 0) {
    throw new Error('The live smoke WAV file has an invalid duration.');
  }
  const samples = buffer.subarray(44);
  if (!samples.some((value) => value !== 0)) {
    throw new Error(
      'The live smoke WAV file is silent. Supply a short synthetic spoken memo.'
    );
  }
  const duration = dataBytes / byteRate;
  if (duration <= 0 || duration > 60) {
    throw new Error('The live smoke WAV must be no longer than 60 seconds.');
  }
  return duration;
}

async function verifyModelAliases(config: AppConfig): Promise<void> {
  const startedAt = Date.now();
  const response = await axios.get('https://api.mistral.ai/v1/models', {
    headers: { Authorization: `Bearer ${config.mistralApiKey}` },
    timeout: 45_000,
  });
  const parsed = ModelListSchema.parse(response.data);
  const cards = Array.isArray(parsed) ? parsed : parsed.data;
  const requested = {
    ocr: config.models.ocr,
    vision: config.models.vision,
    text: config.models.text,
    audio: config.models.audio,
    reconciliation: config.models.reconciliation,
  };
  const resolved = Object.entries(requested).map(([role, alias]) => {
    const card = cards.find(
      (candidate) =>
        candidate.id === alias || candidate.aliases.includes(alias)
    );
    if (!card) {
      throw new Error(
        `Configured ${role} model alias is not available to this account: ${alias}`
      );
    }
    return { role, alias, resolvedModel: card.id };
  });
  console.log(JSON.stringify({ liveSmokeModels: resolved }));
  reportStep({
    step: 'model-alias-verification',
    status: 'passed',
    model: null,
    durationMs: elapsed(startedAt),
    evidenceCount: resolved.length,
  });
}

async function ingestAndConfirm({
  app,
  actorId,
  residentId,
  filename,
  mimeType,
  captureKind,
  captureContext,
  documentType,
  provider,
  mediaDurationSeconds,
  requireStructuredObservation,
}: {
  app: SmokeApp;
  actorId: string;
  residentId: string;
  filename: string;
  mimeType: string;
  captureKind: CaptureKind;
  captureContext: CaptureContext;
  documentType: DocumentType;
  provider: string;
  mediaDurationSeconds?: number;
  requireStructuredObservation: boolean;
}) {
  let ingestion = request(app)
    .post('/api/captures/ingest')
    .set('X-Demo-Actor-Id', actorId)
    .field('residentId', residentId)
    .field('captureKind', captureKind)
    .field('captureContext', captureContext)
    .field('documentType', documentType)
    .field('providerAsWritten', provider)
    .field('specialtyAsWritten', 'Synthetic live acceptance')
    .field('documentDateAsWritten', '31 July 2026');
  if (mediaDurationSeconds !== undefined) {
    ingestion = ingestion.field(
      'mediaDurationSeconds',
      String(mediaDurationSeconds)
    );
  }
  const ingested = await ingestion.attach('file', fs.readFileSync(filename), {
    filename: path.basename(filename),
    contentType: mimeType,
  });
  if (ingested.status !== 201 && typeof ingested.headers.location === 'string') {
    const failedDraftResponse = await request(app)
      .get(ingested.headers.location)
      .set('X-Demo-Actor-Id', actorId);
    if (failedDraftResponse.status === 200) {
      const failedDraft = z
        .object({ draft: DocumentDraftSchema })
        .strict()
        .safeParse(failedDraftResponse.body);
      if (failedDraft.success && failedDraft.data.draft.processingError) {
        throw new Error(
          `Live ${captureKind} ingestion failed validation: ${failedDraft.data.draft.processingError}`
        );
      }
    }
  }
  expectStatus(`Live ${captureKind} ingestion`, ingested, 201);
  const draft = z
    .object({ draft: DocumentDraftSchema })
    .strict()
    .parse(ingested.body).draft;
  const unresolved = draft.uncertainSpans.filter((span) => !span.resolved);
  if (unresolved.length > 0) {
    throw new Error(
      `Live ${captureKind} ingestion correctly required ${unresolved.length} manual correction(s); the automated acceptance cannot confirm uncertain wording.`
    );
  }
  const structuredCount =
    draft.proposedClaims.medications.length +
    draft.proposedClaims.instructions.length +
    draft.proposedClaims.labResults.length +
    draft.proposedObservations.length;
  if (requireStructuredObservation && draft.proposedObservations.length === 0) {
    throw new Error(
      `Live ${captureKind} ingestion returned no structured observation.`
    );
  }
  if (structuredCount === 0) {
    throw new Error(`Live ${captureKind} ingestion returned no structured data.`);
  }

  const confirmed = await request(app)
    .post(`/api/captures/drafts/${draft.id}/confirm`)
    .set('X-Demo-Actor-Id', actorId)
    .send({
      correctedRawText: draft.rawText,
      metadata: {
        documentType: draft.documentType,
        providerAsWritten: draft.providerAsWritten,
        specialtyAsWritten: draft.specialtyAsWritten,
        documentDateAsWritten: draft.documentDateAsWritten,
      },
      claims: draft.proposedClaims,
      observations: draft.proposedObservations,
      resolvedUncertainties: [],
    });
  expectStatus(`Live ${captureKind} confirmation`, confirmed, 201);
  return {
    document: z
      .object({ document: ConfirmedDocumentSchema })
      .strict()
      .parse(confirmed.body).document,
    structuredCount,
  };
}

async function runCaptureSmoke(
  app: SmokeApp,
  config: AppConfig,
  audioPath: string
): Promise<void> {
  let startedAt = Date.now();
  const handwriting = await ingestAndConfirm({
    app,
    actorId: 'specialist-rn-demo',
    residentId: 'resident-d-uncertainty',
    filename: fixturePath('handwritten-rounds-note.png'),
    mimeType: 'image/png',
    captureKind: 'photo',
    captureContext: 'handwritten_note',
    documentType: 'other',
    provider: 'Synthetic facility',
    requireStructuredObservation: true,
  });
  reportStep({
    step: 'handwriting-ocr-structure-confirm',
    status: 'passed',
    model: `${config.models.ocr} + ${config.models.text}`,
    durationMs: elapsed(startedAt),
    evidenceCount: handwriting.document.provenance.length,
  });

  startedAt = Date.now();
  const medicationChart = await ingestAndConfirm({
    app,
    actorId: 'specialist-gp-demo',
    residentId: 'resident-a-medication',
    filename: fixturePath('case-a-apixaban-5-label.png'),
    mimeType: 'image/png',
    captureKind: 'photo',
    captureContext: 'medication_chart',
    documentType: 'prescription_label',
    provider: 'Synthetic GP record',
    requireStructuredObservation: false,
  });
  if (
    !medicationChart.document.claims.medications.some(
      (claim) =>
        claim.nameAsWritten === 'Apixaban' &&
        claim.doseAsWritten === '5 mg'
    )
  ) {
    throw new Error(
      'Live medication-chart processing did not preserve the planted medicine name and dose.'
    );
  }
  reportStep({
    step: 'medication-chart-ocr-vision-structure-confirm',
    status: 'passed',
    model: `${config.models.ocr} + ${config.models.vision} + ${config.models.text}`,
    durationMs: elapsed(startedAt),
    evidenceCount: medicationChart.document.provenance.length,
  });

  startedAt = Date.now();
  const audio = fs.readFileSync(audioPath);
  const voice = await ingestAndConfirm({
    app,
    actorId: 'specialist-rn-demo',
    residentId: 'resident-d-uncertainty',
    filename: audioPath,
    mimeType: 'audio/wav',
    captureKind: 'voice',
    captureContext: 'voice_memo',
    documentType: 'other',
    provider: 'Synthetic facility',
    mediaDurationSeconds: wavDurationSeconds(audio),
    requireStructuredObservation: true,
  });
  if (
    voice.document.rawText.trim().length === 0 ||
    voice.document.transcriptSegments.length === 0
  ) {
    throw new Error('Live Voxtral transcription returned no usable transcript.');
  }
  reportStep({
    step: 'voice-transcription-structure-confirm',
    status: 'passed',
    model: `${config.models.audio} + ${config.models.text}`,
    durationMs: elapsed(startedAt),
    evidenceCount: voice.document.transcriptSegments.length,
  });
}

async function runTranslationSmoke(
  app: SmokeApp,
  config: AppConfig
): Promise<void> {
  const startedAt = Date.now();
  const response = await request(app)
    .post('/api/documents/demo-b-pharmacy/translate')
    .set('X-Demo-Actor-Id', 'caregiver-demo')
    .send({ language: 'zh-CN' });
  expectStatus('Live caregiver translation', response, 201);
  const translation = z
    .object({ translation: TranslationRecordSchema })
    .strict()
    .parse(response.body).translation;
  const medicine = translation.content.medications[0];
  if (
    !medicine ||
    medicine.nameAsWritten !== 'Atorvastatin' ||
    medicine.doseAsWritten !== '20 mg'
  ) {
    throw new Error(
      'Live translation did not preserve the planted medicine name and dose.'
    );
  }
  reportStep({
    step: 'caregiver-translation',
    status: 'passed',
    model: config.models.text,
    durationMs: elapsed(startedAt),
    evidenceCount: translation.content.medications.length,
  });
}

async function runReconciliationSmoke(
  app: SmokeApp,
  config: AppConfig
): Promise<void> {
  const startedAt = Date.now();
  const response = await request(app)
    .post('/api/residents/resident-a-medication/reconcile')
    .set('X-Demo-Actor-Id', 'specialist-coordinator-demo');
  expectStatus('Live deterministic reconciliation explanation', response, 201);
  const reconciliation = z
    .object({ reconciliation: ReconciliationRunSchema })
    .strict()
    .parse(response.body).reconciliation;
  const types = new Set(reconciliation.flags.map((flag) => flag.type));
  if (!types.has('different_dose') || !types.has('possible_interaction')) {
    throw new Error(
      'Live reconciliation did not retain both planted deterministic candidates.'
    );
  }
  reportStep({
    step: 'deterministic-signal-explanation',
    status: 'passed',
    model: config.models.reconciliation,
    durationMs: elapsed(startedAt),
    evidenceCount: reconciliation.flags.length,
  });
}

async function runClinicalAgentSmoke(
  app: SmokeApp,
  config: AppConfig
): Promise<void> {
  const startedAt = Date.now();
  const created = await request(app)
    .post('/api/residents/resident-a-medication/conversations')
    .set('X-Demo-Actor-Id', 'specialist-rn-demo')
    .send({ title: 'Synthetic live clinical-agent check' });
  expectStatus('Live clinical-agent conversation', created, 201);
  const conversation = z
    .object({ conversation: ClinicalConversationSchema })
    .strict()
    .parse(created.body).conversation;
  const answered = await request(app)
    .post(`/api/conversations/${conversation.id}/messages`)
    .set('X-Demo-Actor-Id', 'specialist-rn-demo')
    .send({
      question:
        'What apixaban doses are documented? Include dates and source references, and do not choose a current dose.',
    });
  expectStatus('Live grounded clinical-agent answer', answered, 201);
  const updated = z
    .object({ conversation: ClinicalConversationSchema })
    .strict()
    .parse(answered.body).conversation;
  const answer = updated.messages.find((message) => message.role === 'assistant')?.answer;
  if (!answer || answer.audience !== 'clinical_staff' || answer.citations.length === 0) {
    throw new Error('Live clinical agent returned no cited clinical-staff answer.');
  }
  if (answer.model !== config.models.text) {
    throw new Error('Live clinical agent did not report the configured Mistral text model.');
  }
  reportStep({
    step: 'role-specific-grounded-clinical-agent',
    status: 'passed',
    model: answer.model,
    durationMs: elapsed(startedAt),
    evidenceCount: answer.citations.length,
  });
}

async function runBriefingSummarySmoke(
  app: SmokeApp,
  config: AppConfig
): Promise<void> {
  const startedAt = Date.now();
  const response = await request(app)
    .post('/api/residents/resident-a-medication/briefing-packs')
    .set('X-Demo-Actor-Id', 'specialist-coordinator-demo');
  expectStatus('Live AI briefing summary', response, 201);
  const pack = z
    .object({ briefingPack: BriefingPackSchema })
    .strict()
    .parse(response.body).briefingPack;
  if (pack.snapshot.aiSummary.model !== config.models.text) {
    throw new Error('Live briefing summary did not report the configured Mistral text model.');
  }
  const evidenceCount =
    pack.snapshot.aiSummary.positives.length + pack.snapshot.aiSummary.concerns.length;
  reportStep({
    step: 'cited-ai-briefing-summary',
    status: 'passed',
    model: pack.snapshot.aiSummary.model,
    durationMs: elapsed(startedAt),
    evidenceCount,
  });
}

async function main(): Promise<void> {
  const loaded = loadConfig();
  if (!loaded.mistralApiKey) {
    throw new Error('MISTRAL_API_KEY is not configured in server/.env.');
  }
  const audioArgument = process.argv[2];
  if (!audioArgument) {
    throw new Error(
      'Pass a path to a short synthetic spoken WAV: npm run smoke:live -- /absolute/path/to/memo.wav'
    );
  }
  const audioPath = path.resolve(audioArgument);
  if (!fs.existsSync(audioPath)) {
    throw new Error('The supplied synthetic live-smoke WAV does not exist.');
  }
  wavDurationSeconds(fs.readFileSync(audioPath));

  const temporaryDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'care-circle-live-smoke-')
  );
  const config: AppConfig = {
    ...loaded,
    databasePath: path.join(temporaryDirectory, 'care-circle.sqlite'),
    storagePath: path.join(temporaryDirectory, 'uploads'),
    fixtureMode: false,
  };
  const database = createDatabase(config.databasePath);
  try {
    seedFixtureScenarioData(database, config.storagePath);
    const app = createApp({
      database,
      config,
      now: () => new Date(FIXED_NOW),
    });
    await verifyModelAliases(config);
    await runCaptureSmoke(app, config, audioPath);
    await runTranslationSmoke(app, config);
    await runReconciliationSmoke(app, config);
    await runClinicalAgentSmoke(app, config);
    await runBriefingSummarySmoke(app, config);
    console.log(
      JSON.stringify({
        liveSmokeSummary: {
          status: 'passed',
          syntheticOnly: true,
          credentialsPrinted: false,
        },
      })
    );
  } finally {
    database.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

void main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : 'Unknown live smoke failure.';
  console.error(
    JSON.stringify({
      liveSmokeSummary: {
        status: 'failed',
        message,
        credentialsPrinted: false,
      },
    })
  );
  process.exitCode = 1;
});
