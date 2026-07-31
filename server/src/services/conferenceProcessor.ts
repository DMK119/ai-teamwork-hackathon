import crypto from 'node:crypto';
import fs from 'node:fs';

import axios, { type AxiosInstance } from 'axios';
import FormData from 'form-data';
import { z } from 'zod';

import type { AppConfig } from '../config';
import {
  ConferenceActionProposalSchema,
  ConferenceDecisionProposalSchema,
  DisciplineSchema,
  TranscriptSegmentSchema,
  UncertainSpanSchema,
  type ConferenceActionProposal,
  type ConferenceDecisionProposal,
  type ConferenceNoteKind,
  type TranscriptSegment,
  type UncertainSpan,
} from '../contracts';
import { fixturePath } from './fixtureDocuments';

export interface ProcessedConferenceNotes {
  rawNotes: string;
  transcriptSegments: TranscriptSegment[];
  uncertainSpans: UncertainSpan[];
  decisions: ConferenceDecisionProposal[];
  actionItems: ConferenceActionProposal[];
}

const StructuredConferenceNotesSchema = z
  .object({
    decisions: z.array(ConferenceDecisionProposalSchema).max(30),
    actionItems: z.array(ConferenceActionProposalSchema).max(30),
  })
  .strict();

const AudioTranscriptionSchema = z
  .object({
    text: z.string().trim().min(1),
    segments: z
      .array(
        z
          .object({
            start: z.number().nonnegative(),
            end: z.number().positive(),
            text: z.string(),
            confidence: z.number().min(0).max(1).nullable().optional(),
          })
          .passthrough()
      )
      .optional(),
  })
  .passthrough();

const LiveResponseSchema = z
  .object({
    choices: z.array(
      z.object({
        message: z.object({ content: z.string() }).passthrough(),
      })
    ),
  })
  .passthrough();

const DISCIPLINE_ALIASES: Record<string, z.infer<typeof DisciplineSchema>> = {
  rn: 'registered_nurse',
  nursing: 'registered_nurse',
  registered_nurse: 'registered_nurse',
  physio: 'physiotherapy',
  physiotherapy: 'physiotherapy',
  dietitian: 'dietetics',
  dietetics: 'dietetics',
  gp: 'general_practice',
  general_practice: 'general_practice',
  pharmacist: 'pharmacy',
  pharmacy: 'pharmacy',
  coordinator: 'coordinator',
};

export class ConferenceProcessingError extends Error {}

function nullable(value: string | undefined): string | null {
  return value?.trim() || null;
}

function normaliseDiscipline(value: string | undefined) {
  if (!value) return null;
  return DISCIPLINE_ALIASES[value.trim().toLowerCase().replaceAll(' ', '_')] ?? null;
}

function parseFixtureTypedNotes(
  conferenceId: string,
  typedNotes: string
): ProcessedConferenceNotes {
  const lines = typedNotes
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const globalSource = lines
    .find((line) => line.toLowerCase().startsWith('source:'))
    ?.slice('source:'.length)
    .trim();
  const decisions = lines
    .filter((line) => line.toLowerCase().startsWith('decision:'))
    .map((line, index) => ({
      id: `${conferenceId}-proposed-decision-${index + 1}`,
      decisionAsWritten: line.slice('decision:'.length).trim(),
      sourceDiscussionItemId: null,
      sourceDiscussionItemLabelAsWritten: nullable(globalSource),
    }))
    .filter((decision) => decision.decisionAsWritten.length > 0);
  const actionItems = lines
    .filter((line) => line.toLowerCase().startsWith('action:'))
    .map((line, index) => {
      const fields = line.split('|').map((field) => field.trim());
      const fieldValue = (label: string) =>
        fields
          .find((field) => field.toLowerCase().startsWith(`${label.toLowerCase()}:`))
          ?.slice(label.length + 1)
          .trim();
      return {
        id: `${conferenceId}-proposed-action-${index + 1}`,
        actionAsWritten: fields[0].slice('action:'.length).trim(),
        responsibleDiscipline: normaliseDiscipline(
          fieldValue('Responsible discipline')
        ),
        responsiblePersonAsWritten: nullable(fieldValue('Responsible person')),
        dueDateAsWritten: nullable(fieldValue('Due')),
        dueDateIso: nullable(fieldValue('Due ISO')),
        sourceDiscussionItemId: null,
        sourceDiscussionItemLabelAsWritten: nullable(
          fieldValue('Source') ?? globalSource
        ),
      };
    })
    .filter((action) => action.actionAsWritten.length > 0);

  const parsed = StructuredConferenceNotesSchema.safeParse({
    decisions,
    actionItems,
  });
  if (!parsed.success || decisions.length + actionItems.length === 0) {
    throw new ConferenceProcessingError(
      'Fixture conference notes must contain a Decision: or Action: line.'
    );
  }
  return {
    rawNotes: typedNotes.trim(),
    transcriptSegments: [],
    uncertainSpans: [],
    decisions: parsed.data.decisions,
    actionItems: parsed.data.actionItems,
  };
}

function fixtureVoiceNotes(
  conferenceId: string,
  buffer: Buffer
): ProcessedConferenceNotes | null {
  const fixture = fs.readFileSync(fixturePath('uncertain-hydration-memo.wav'));
  const suppliedHash = crypto.createHash('sha256').update(buffer).digest('hex');
  const fixtureHash = crypto.createHash('sha256').update(fixture).digest('hex');
  if (suppliedHash !== fixtureHash) return null;
  const rawNotes = 'Resident ate half lunch and drank 20? mL water.';
  return {
    rawNotes,
    transcriptSegments: [
      {
        id: 'conference-transcript-segment-1',
        startSeconds: 0,
        endSeconds: 1,
        text: rawNotes,
        confidence: 0.54,
      },
    ],
    uncertainSpans: [
      {
        fieldPath: 'rawNotes',
        textAsRead: rawNotes,
        reason:
          'One spoken quantity has low transcription confidence. Listen and correct it before confirming conference outcomes.',
        sourcePage: null,
        sourceBlockIds: ['conference-transcript-segment-1'],
        resolved: false,
      },
    ],
    decisions: [
      {
        id: `${conferenceId}-proposed-decision-1`,
        decisionAsWritten: rawNotes,
        sourceDiscussionItemId: null,
        sourceDiscussionItemLabelAsWritten: 'Conference voice note',
      },
    ],
    actionItems: [],
  };
}

function mistralClient(apiKey: string): AxiosInstance {
  return axios.create({
    baseURL: 'https://api.mistral.ai',
    headers: { Authorization: `Bearer ${apiKey}` },
    timeout: 45_000,
  });
}

async function transcribeVoice(
  client: AxiosInstance,
  config: AppConfig,
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<{
  rawNotes: string;
  transcriptSegments: TranscriptSegment[];
  uncertainSpans: UncertainSpan[];
}> {
  const form = new FormData();
  form.append('model', config.models.audio);
  form.append('file', buffer, { filename, contentType: mimeType });
  form.append('timestamp_granularities[]', 'segment');
  const response = await client.post('/v1/audio/transcriptions', form, {
    headers: form.getHeaders(),
  });
  const parsed = AudioTranscriptionSchema.parse(response.data);
  const suppliedSegments =
    parsed.segments && parsed.segments.length > 0
      ? parsed.segments
      : [{ start: 0, end: 1, text: parsed.text, confidence: null }];
  const transcriptSegments = TranscriptSegmentSchema.array().parse(
    suppliedSegments.map((segment, index) => ({
      id: `conference-transcript-segment-${index + 1}`,
      startSeconds: segment.start,
      endSeconds: segment.end,
      text: segment.text,
      confidence: segment.confidence ?? null,
    }))
  );
  const uncertainSegments = transcriptSegments.filter(
    (segment) =>
      segment.text.includes('?') ||
      (segment.confidence !== null && segment.confidence < 0.65)
  );
  return {
    rawNotes: parsed.text,
    transcriptSegments,
    uncertainSpans:
      uncertainSegments.length > 0
        ? [
            UncertainSpanSchema.parse({
              fieldPath: 'rawNotes',
              textAsRead: parsed.text,
              reason:
                'Voxtral marked part of this conference transcript as low confidence. Listen and correct it before confirmation.',
              sourcePage: null,
              sourceBlockIds: uncertainSegments.map((segment) => segment.id),
              resolved: false,
            }),
          ]
        : [],
  };
}

function assertSourceBacked(
  rawNotes: string,
  decisions: ConferenceDecisionProposal[],
  actionItems: ConferenceActionProposal[]
): void {
  const normalizedSource = rawNotes.toLocaleLowerCase();
  const requiredWording = [
    ...decisions.map((decision) => decision.decisionAsWritten),
    ...actionItems.flatMap((action) => [
      action.actionAsWritten,
      action.responsiblePersonAsWritten,
      action.dueDateAsWritten,
    ]),
  ].filter((value): value is string => Boolean(value));
  if (
    requiredWording.some(
      (wording) => !normalizedSource.includes(wording.toLocaleLowerCase())
    )
  ) {
    throw new ConferenceProcessingError(
      'Conference extraction added wording that was not present in the notes.'
    );
  }
}

async function structureLiveNotes(
  client: AxiosInstance,
  config: AppConfig,
  conferenceId: string,
  rawNotes: string,
  sourceDiscussionItems: Array<{ id: string; label: string }>
): Promise<{
  decisions: ConferenceDecisionProposal[];
  actionItems: ConferenceActionProposal[];
}> {
  const response = await client.post('/v1/chat/completions', {
    model: config.models.text,
    temperature: 0,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          'Extract only explicit conference decisions and action items. Return strict JSON with decisions and actionItems arrays matching the supplied shape. decisionAsWritten, actionAsWritten, responsiblePersonAsWritten, dueDateAsWritten, and source labels must be exact substrings of the notes. Do not create clinical advice, infer a treatment, choose between conflicting records, or invent an owner or date. Use null when absent.',
      },
      {
        role: 'user',
        content: JSON.stringify({
          rawNotes,
          sourceDiscussionItems,
          requiredShape: {
            decisions: [
              {
                id: 'string',
                decisionAsWritten: 'exact source substring',
                sourceDiscussionItemId: 'supplied ID or null',
                sourceDiscussionItemLabelAsWritten: 'exact source substring or null',
              },
            ],
            actionItems: [
              {
                id: 'string',
                actionAsWritten: 'exact source substring',
                responsibleDiscipline:
                  'registered_nurse | physiotherapy | dietetics | general_practice | pharmacy | coordinator | null',
                responsiblePersonAsWritten: 'exact source substring or null',
                dueDateAsWritten: 'exact source substring or null',
                dueDateIso: 'YYYY-MM-DD or null',
                sourceDiscussionItemId: 'supplied ID or null',
                sourceDiscussionItemLabelAsWritten: 'exact source substring or null',
              },
            ],
          },
        }),
      },
    ],
  });
  const content = LiveResponseSchema.parse(response.data).choices[0]?.message.content;
  if (!content) {
    throw new ConferenceProcessingError(
      'Mistral returned no structured conference outcomes.'
    );
  }
  const structured = StructuredConferenceNotesSchema.parse(JSON.parse(content));
  const knownSourceIds = new Set(sourceDiscussionItems.map((item) => item.id));
  if (
    [...structured.decisions, ...structured.actionItems].some(
      (item) =>
        item.sourceDiscussionItemId !== null &&
        !knownSourceIds.has(item.sourceDiscussionItemId)
    )
  ) {
    throw new ConferenceProcessingError(
      'Conference extraction referenced an unknown discussion item.'
    );
  }
  const decisions = structured.decisions.map((decision, index) => ({
    ...decision,
    id: `${conferenceId}-proposed-decision-${index + 1}`,
  }));
  const actionItems = structured.actionItems.map((action, index) => ({
    ...action,
    id: `${conferenceId}-proposed-action-${index + 1}`,
  }));
  assertSourceBacked(rawNotes, decisions, actionItems);
  return { decisions, actionItems };
}

export async function processConferenceNotes({
  config,
  conferenceId,
  noteKind,
  typedNotes,
  buffer,
  originalFilename,
  mimeType,
  sourceDiscussionItems,
}: {
  config: AppConfig;
  conferenceId: string;
  noteKind: ConferenceNoteKind;
  typedNotes: string | null;
  buffer: Buffer | null;
  originalFilename: string | null;
  mimeType: string | null;
  sourceDiscussionItems: Array<{ id: string; label: string }>;
}): Promise<ProcessedConferenceNotes> {
  if (config.fixtureMode) {
    if (noteKind === 'typed' && typedNotes) {
      return parseFixtureTypedNotes(conferenceId, typedNotes);
    }
    if (noteKind === 'voice' && buffer) {
      const fixture = fixtureVoiceNotes(conferenceId, buffer);
      if (fixture) return fixture;
    }
    throw new ConferenceProcessingError(
      'Use the approved synthetic conference note format or voice fixture.'
    );
  }
  if (!config.mistralApiKey) {
    throw new ConferenceProcessingError(
      'Live conference-note processing is not configured.'
    );
  }

  try {
    const client = mistralClient(config.mistralApiKey);
    const noteSource =
      noteKind === 'voice'
        ? await transcribeVoice(
            client,
            config,
            buffer!,
            originalFilename!,
            mimeType!
          )
        : {
            rawNotes: typedNotes!,
            transcriptSegments: [],
            uncertainSpans: [],
          };
    const structured = await structureLiveNotes(
      client,
      config,
      conferenceId,
      noteSource.rawNotes,
      sourceDiscussionItems
    );
    return { ...noteSource, ...structured };
  } catch (error) {
    if (error instanceof ConferenceProcessingError) throw error;
    throw new ConferenceProcessingError(
      error instanceof Error
        ? `Conference-note processing failed: ${error.message}`
        : 'Conference-note processing failed.'
    );
  }
}
