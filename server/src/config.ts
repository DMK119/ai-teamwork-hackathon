import path from 'node:path';
import { z } from 'zod';

const EnvironmentSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  DATABASE_PATH: z.string().min(1).default('./data/care-circle.sqlite'),
  STORAGE_PATH: z.string().min(1).default('./uploads'),
  FIXTURE_MODE: z
    .string()
    .optional()
    .transform((value) => value === 'true'),
  MISTRAL_API_KEY: z.string().optional(),
  MISTRAL_OCR_MODEL: z.string().min(1).default('mistral-ocr-latest'),
  MISTRAL_VISION_MODEL: z.string().min(1).default('pixtral-large-latest'),
  MISTRAL_TEXT_MODEL: z.string().min(1).default('mistral-small-latest'),
  MISTRAL_AUDIO_MODEL: z.string().min(1).default('voxtral-mini-latest'),
  MISTRAL_RECONCILIATION_MODEL: z.string().min(1).default('mistral-medium-latest'),
});

export interface AppConfig {
  port: number;
  databasePath: string;
  storagePath: string;
  fixtureMode: boolean;
  mistralApiKey?: string;
  models: {
    ocr: string;
    vision: string;
    text: string;
    audio: string;
    reconciliation: string;
  };
}

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvironmentSchema.parse(environment);
  return {
    port: parsed.PORT,
    databasePath: path.resolve(parsed.DATABASE_PATH),
    storagePath: path.resolve(parsed.STORAGE_PATH),
    fixtureMode: parsed.FIXTURE_MODE,
    mistralApiKey: parsed.MISTRAL_API_KEY || undefined,
    models: {
      ocr: parsed.MISTRAL_OCR_MODEL,
      vision: parsed.MISTRAL_VISION_MODEL,
      text: parsed.MISTRAL_TEXT_MODEL,
      audio: parsed.MISTRAL_AUDIO_MODEL,
      reconciliation: parsed.MISTRAL_RECONCILIATION_MODEL,
    },
  };
}
