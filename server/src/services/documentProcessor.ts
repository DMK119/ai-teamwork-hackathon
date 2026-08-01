import axios, { type AxiosInstance } from 'axios';
import FormData from 'form-data';
import { z } from 'zod';

import type { AppConfig } from '../config';
import {
  CareInstructionClaimSchema,
  ClaimSetSchema,
  type CaptureContext,
  type CaptureKind,
  type ClaimSet,
  type Confidence,
  type DocumentType,
  LabResultClaimSchema,
  MedicationClaimSchema,
  ObservationClaimSchema,
  type ObservationClaim,
  type Provenance,
  type TranscriptSegment,
  type UncertainSpan,
  UncertainSpanSchema,
} from '../contracts';
import { extractDocxText, extractPdfText } from '../lib/textExtract';
import { findFixtureDocument } from './fixtureDocuments';

interface ProcessedDocument {
  rawText: string;
  extractionConfidence: Confidence;
  provenance: Provenance[];
  uncertainSpans: UncertainSpan[];
  claims: ClaimSet;
  observations: ObservationClaim[];
  transcriptSegments: TranscriptSegment[];
}

interface OcrBlock {
  type?: string;
  content?: string;
  top_left_x?: number;
  top_left_y?: number;
  bottom_right_x?: number;
  bottom_right_y?: number;
}

const OcrResponseSchema = z
  .object({
    pages: z.array(
      z
        .object({
          index: z.number().int().nonnegative(),
          markdown: z.string(),
          blocks: z.array(z.record(z.string(), z.unknown())).nullable().optional(),
          confidence_scores: z
            .object({
              average_page_confidence_score: z.number().min(0).max(1).optional(),
              minimum_page_confidence_score: z.number().min(0).max(1).optional(),
              word_confidence_scores: z.array(z.record(z.string(), z.unknown())).optional(),
            })
            .nullable()
            .optional(),
        })
        .passthrough()
    ),
  })
  .passthrough();

const ModelMedicationClaimSchema = MedicationClaimSchema.omit({
  normalizedName: true,
}).strict();

const ModelClaimSetSchema = z
  .object({
    medications: z.array(ModelMedicationClaimSchema),
    instructions: z.array(CareInstructionClaimSchema),
    labResults: z.array(LabResultClaimSchema),
  })
  .strict();

const StructuredExtractionSchema = z
  .object({
    claims: ModelClaimSetSchema,
    observations: z.array(ObservationClaimSchema).default([]),
    uncertainSpans: z.array(UncertainSpanSchema),
  })
  .strict();

const AudioTranscriptionSchema = z
  .object({
    text: z.string(),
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

export class DocumentProcessingError extends Error {
  constructor(message: string) {
    super(message);
  }
}

function mistralClient(apiKey: string): AxiosInstance {
  return axios.create({
    baseURL: 'https://api.mistral.ai',
    headers: { Authorization: `Bearer ${apiKey}` },
    timeout: 45_000,
  });
}

function confidenceLabel(score: number | null): Confidence {
  if (score === null) return 'medium';
  if (score >= 0.9) return 'high';
  if (score >= 0.75) return 'medium';
  if (score >= 0.55) return 'low';
  return 'uncertain';
}

function mapOcrProvenance(
  pages: z.infer<typeof OcrResponseSchema>['pages']
): { provenance: Provenance[]; averageConfidence: number | null } {
  const provenance: Provenance[] = [];
  const pageConfidences: number[] = [];

  for (const page of pages) {
    const pageConfidence = page.confidence_scores?.average_page_confidence_score;
    if (typeof pageConfidence === 'number') {
      pageConfidences.push(pageConfidence);
    }

    const blocks = (page.blocks ?? []) as OcrBlock[];
    if (blocks.length === 0) {
      provenance.push({
        page: page.index,
        blockId: `page-${page.index + 1}`,
        text: page.markdown,
        confidence: pageConfidence ?? null,
        boundingBox: null,
      });
      continue;
    }

    blocks.forEach((block, index) => {
      const hasBox =
        typeof block.top_left_x === 'number' &&
        typeof block.top_left_y === 'number' &&
        typeof block.bottom_right_x === 'number' &&
        typeof block.bottom_right_y === 'number';
      provenance.push({
        page: page.index,
        blockId: `page-${page.index + 1}-block-${index + 1}`,
        text: block.content ?? '',
        confidence: pageConfidence ?? null,
        boundingBox: hasBox
          ? {
              x: block.top_left_x!,
              y: block.top_left_y!,
              width: Math.max(0, block.bottom_right_x! - block.top_left_x!),
              height: Math.max(0, block.bottom_right_y! - block.top_left_y!),
            }
          : null,
      });
    });
  }

  return {
    provenance,
    averageConfidence:
      pageConfidences.length > 0
        ? pageConfidences.reduce((sum, score) => sum + score, 0) / pageConfidences.length
        : null,
  };
}

async function runOcr({
  client,
  config,
  buffer,
  mimeType,
}: {
  client: AxiosInstance;
  config: AppConfig;
  buffer: Buffer;
  mimeType: string;
}) {
  const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;
  const isImage = mimeType.startsWith('image/');
  const response = await client.post('/v1/ocr', {
    model: config.models.ocr,
    document: isImage
      ? { type: 'image_url', image_url: dataUrl }
      : { type: 'document_url', document_url: dataUrl },
    include_image_base64: false,
    include_blocks: true,
    confidence_scores_granularity: 'word',
  });
  return OcrResponseSchema.parse(response.data);
}

async function addVisibleContext({
  client,
  config,
  buffer,
  mimeType,
  rawText,
  captureContext,
}: {
  client: AxiosInstance;
  config: AppConfig;
  buffer: Buffer;
  mimeType: string;
  rawText: string;
  captureContext: CaptureContext;
}): Promise<string> {
  const response = await client.post('/v1/chat/completions', {
    model: config.models.vision,
    temperature: 0,
    messages: [
      {
        role: 'system',
        content:
          'Read only wording visibly present in this photographed aged-care note, whiteboard, chart, or label. Preserve the wording. Never infer a medicine from pill colour, shape, container appearance, or other visual similarity. Mark unclear characters with a question mark. Do not add clinical interpretation.',
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Capture context: ${captureContext}\nOCR text for comparison:\n${rawText}\n\nReturn only additional or corrected visible wording.`,
          },
          {
            type: 'image_url',
            image_url: `data:${mimeType};base64,${buffer.toString('base64')}`,
          },
        ],
      },
    ],
  });

  const content = z
    .object({
      choices: z.array(
        z.object({
          message: z.object({ content: z.string() }).passthrough(),
        })
      ),
    })
    .passthrough()
    .parse(response.data).choices[0]?.message.content;

  return content ? `${rawText}\n\nVisible context cross-check:\n${content}` : rawText;
}

async function transcribeVoice({
  client,
  config,
  buffer,
  mimeType,
  filename,
}: {
  client: AxiosInstance;
  config: AppConfig;
  buffer: Buffer;
  mimeType: string;
  filename: string;
}): Promise<{
  rawText: string;
  transcriptSegments: TranscriptSegment[];
  provenance: Provenance[];
  averageConfidence: number | null;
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
  const transcriptSegments = suppliedSegments.map((segment, index) => ({
    id: `transcript-segment-${index + 1}`,
    startSeconds: segment.start,
    endSeconds: segment.end,
    text: segment.text,
    confidence: segment.confidence ?? null,
  }));
  const scores = transcriptSegments
    .map((segment) => segment.confidence)
    .filter((score): score is number => score !== null);
  return {
    rawText: parsed.text,
    transcriptSegments,
    provenance: transcriptSegments.map((segment) => ({
      page: null,
      blockId: segment.id,
      text: segment.text,
      confidence: segment.confidence,
      boundingBox: null,
    })),
    averageConfidence:
      scores.length > 0 ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
  };
}

async function structureClaims({
  client,
  config,
  draftId,
  documentType,
  rawText,
  provenance,
}: {
  client: AxiosInstance;
  config: AppConfig;
  draftId: string;
  documentType: DocumentType;
  rawText: string;
  provenance: Provenance[];
}): Promise<Pick<ProcessedDocument, 'claims' | 'observations' | 'uncertainSpans'>> {
  const response = await client.post('/v1/chat/completions', {
    model: config.models.text,
    temperature: 0,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          'Extract only explicit source claims. Return strict JSON with exactly three keys: claims, observations, and uncertainSpans. claims must contain medications, instructions, and labResults arrays matching the supplied contract. Use source wording verbatim. For each medication, nameAsWritten contains only the medicine name exactly as shown; never append its dose, route, schedule, or instruction. Put the exact dose in doseAsWritten. Do not return normalizedName; the server derives comparison values deterministically. Never infer medicine identity from appearance, never guess unclear characters, and never add advice, a diagnosis, or a dose. IDs must be unique strings. sourcePage is zero-based. sourceBlockIds may only use supplied block IDs. Mark every unclear field in uncertainSpans with resolved=false.',
      },
      {
        role: 'user',
        content: JSON.stringify({
          draftId,
          documentType,
          rawText,
          provenance,
          requiredClaimShape: {
            medications: [
              {
                id: 'string',
                nameAsWritten: 'exact medicine name only; exclude dose and schedule',
                doseAsWritten: 'string or null',
                routeAsWritten: 'string or null',
                frequencyAsWritten: 'string or null',
                timingAsWritten: 'string or null',
                foodInstructionAsWritten: 'string or null',
                status: 'start | continue | stop | unclear',
                indicationAsWritten: 'string or null',
                prescriberAsWritten: 'string or null',
                confidence: 'high | medium | low | uncertain',
                sourcePage: 'integer or null',
                sourceBlockIds: ['string'],
              },
            ],
            instructions: [
              {
                id: 'string',
                instructionAsWritten: 'string',
                category: 'medication | monitoring | appointment | test | referral | other',
                state: 'planned | completed | cancelled | unclear',
                dueDateAsWritten: 'string or null',
                dueDateIso: 'YYYY-MM-DD or null',
                responsiblePartyAsWritten: 'string or null',
                confidence: 'high | medium | low | uncertain',
                sourcePage: 'integer or null',
                sourceBlockIds: ['string'],
              },
            ],
            labResults: [
              {
                id: 'string',
                testNameAsWritten: 'string',
                valueAsWritten: 'string',
                unitAsWritten: 'string or null',
                referenceRangeAsWritten: 'string or null',
                collectionDateAsWritten: 'string or null',
                confidence: 'high | medium | low | uncertain',
                sourcePage: 'integer or null',
                sourceBlockIds: ['string'],
              },
            ],
            observations: [
              {
                id: 'string',
                category:
                  'medication | nutrition_weight | mobility_falls | symptoms_general | tests_monitoring | appointments_referrals | care_instruction',
                textAsWritten: 'verbatim source wording',
                valueAsWritten: 'string or null',
                unitAsWritten: 'string or null',
                observedDateAsWritten: 'string or null',
                confidence: 'high | medium | low | uncertain',
                sourcePage: 'integer or null',
                sourceBlockIds: ['string'],
              },
            ],
          },
          requiredUncertainSpanShape: [
            {
              fieldPath: 'claims array path such as medications.0.doseAsWritten',
              textAsRead: 'string',
              reason: 'string',
              sourcePage: 'integer or null',
              sourceBlockIds: ['string'],
              resolved: false,
            },
          ],
        }),
      },
    ],
  });

  const content = z
    .object({
      choices: z.array(
        z.object({
          message: z.object({ content: z.string() }).passthrough(),
        })
      ),
    })
    .passthrough()
    .parse(response.data).choices[0]?.message.content;

  if (!content) {
    throw new DocumentProcessingError('Mistral returned no structured extraction.');
  }
  const structured = StructuredExtractionSchema.parse(JSON.parse(content));
  const knownBlockIds = new Set(
    provenance.map((item) => item.blockId).filter((blockId): blockId is string => Boolean(blockId))
  );
  const sourceIds = [
    ...structured.claims.medications,
    ...structured.claims.instructions,
    ...structured.claims.labResults,
    ...structured.observations,
  ].flatMap((claim) => claim.sourceBlockIds);
  if (sourceIds.some((sourceId) => !knownBlockIds.has(sourceId))) {
    throw new DocumentProcessingError('Structured extraction referenced an unknown source block.');
  }

  const sourceWording = [
    ...structured.claims.medications.flatMap((claim) => [
      claim.nameAsWritten,
      claim.doseAsWritten,
      claim.routeAsWritten,
      claim.frequencyAsWritten,
      claim.timingAsWritten,
      claim.foodInstructionAsWritten,
      claim.indicationAsWritten,
      claim.prescriberAsWritten,
    ]),
    ...structured.claims.instructions.flatMap((claim) => [
      claim.instructionAsWritten,
      claim.dueDateAsWritten,
      claim.responsiblePartyAsWritten,
    ]),
    ...structured.claims.labResults.flatMap((claim) => [
      claim.testNameAsWritten,
      claim.valueAsWritten,
      claim.unitAsWritten,
      claim.referenceRangeAsWritten,
      claim.collectionDateAsWritten,
    ]),
    ...structured.observations.flatMap((claim) => [
      claim.textAsWritten,
      claim.valueAsWritten,
      claim.unitAsWritten,
      claim.observedDateAsWritten,
    ]),
  ].filter((value): value is string => Boolean(value));
  if (sourceWording.some((wording) => !rawText.includes(wording))) {
    throw new DocumentProcessingError(
      'Structured extraction added wording that was not present in the source.'
    );
  }
  if (
    structured.claims.medications.some(
      (claim) =>
        claim.doseAsWritten !== null &&
        claim.nameAsWritten.includes(claim.doseAsWritten)
    )
  ) {
    throw new DocumentProcessingError(
      'Structured extraction merged a medicine dose into its name.'
    );
  }

  return {
    uncertainSpans: structured.uncertainSpans,
    claims: ClaimSetSchema.parse({
      medications: structured.claims.medications.map((claim, index) => ({
        ...claim,
        id: `${draftId}-med-${index + 1}`,
        normalizedName: null,
      })),
      instructions: structured.claims.instructions.map((claim, index) => ({
        ...claim,
        id: `${draftId}-instruction-${index + 1}`,
      })),
      labResults: structured.claims.labResults.map((claim, index) => ({
        ...claim,
        id: `${draftId}-lab-${index + 1}`,
      })),
    }),
    observations: structured.observations.map((claim, index) => ({
      ...claim,
      id: `${draftId}-observation-${index + 1}`,
    })),
  };
}

export async function processDocument({
  config,
  buffer,
  mimeType,
  documentType,
  draftId,
  captureKind = 'document',
  captureContext = 'care_document',
  originalFilename = 'source',
  typedText = null,
}: {
  config: AppConfig;
  buffer: Buffer;
  mimeType: string;
  documentType: DocumentType;
  draftId: string;
  captureKind?: CaptureKind;
  captureContext?: CaptureContext;
  originalFilename?: string;
  typedText?: string | null;
}): Promise<ProcessedDocument> {
  if (captureKind === 'typed') {
    if (!typedText?.trim()) {
      throw new DocumentProcessingError('A typed observation is required.');
    }
    return {
      rawText: typedText.trim(),
      extractionConfidence: 'high',
      provenance: [
        {
          page: null,
          blockId: 'typed-observation-1',
          text: typedText.trim(),
          confidence: 1,
          boundingBox: null,
        },
      ],
      uncertainSpans: [],
      claims: { medications: [], instructions: [], labResults: [] },
      observations: [
        {
          id: `${draftId}-observation-1`,
          category: 'symptoms_general',
          textAsWritten: typedText.trim(),
          valueAsWritten: null,
          unitAsWritten: null,
          observedDateAsWritten: null,
          confidence: 'high',
          sourcePage: null,
          sourceBlockIds: ['typed-observation-1'],
        },
      ],
      transcriptSegments: [],
    };
  }

  if (config.fixtureMode) {
    const fixture = findFixtureDocument(buffer, draftId);
    if (fixture) {
      return {
        ...fixture,
        observations: fixture.observations ?? [],
        transcriptSegments: fixture.transcriptSegments ?? [],
      };
    }
    throw new DocumentProcessingError(
      'This file is not one of the approved synthetic fixtures. Retry with live processing enabled.'
    );
  }

  if (!config.mistralApiKey) {
    throw new DocumentProcessingError('Live document processing is not configured.');
  }

  try {
    const client = mistralClient(config.mistralApiKey);
    let rawText = '';
    let provenance: Provenance[] = [];
    let averageConfidence: number | null = null;
    let transcriptSegments: TranscriptSegment[] = [];

    if (captureKind === 'voice') {
      const transcription = await transcribeVoice({
        client,
        config,
        buffer,
        mimeType,
        filename: originalFilename,
      });
      rawText = transcription.rawText;
      provenance = transcription.provenance;
      transcriptSegments = transcription.transcriptSegments;
      averageConfidence = transcription.averageConfidence;
    } else if (mimeType === 'application/pdf') {
      rawText = await extractPdfText(buffer);
    } else if (
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      rawText = await extractDocxText(buffer);
    }

    if (captureKind !== 'voice' && rawText.trim().length < 40) {
      const ocr = await runOcr({ client, config, buffer, mimeType });
      rawText = ocr.pages.map((page) => page.markdown).join('\n\n').trim();
      const mapped = mapOcrProvenance(ocr.pages);
      provenance = mapped.provenance;
      averageConfidence = mapped.averageConfidence;
    } else {
      provenance = [
        {
          page: 0,
          blockId: 'digital-text-1',
          text: rawText,
          confidence: 1,
          boundingBox: null,
        },
      ];
      averageConfidence = 1;
    }

    if (
      captureKind === 'photo' &&
      mimeType.startsWith('image/') &&
      (captureContext !== 'handwritten_note' ||
        averageConfidence === null ||
        averageConfidence < 0.9 ||
        rawText.length < 120)
    ) {
      rawText = await addVisibleContext({
        client,
        config,
        buffer,
        mimeType,
        rawText,
        captureContext,
      });
    }

    let structured:
      | Pick<
          ProcessedDocument,
          'claims' | 'observations' | 'uncertainSpans'
        >
      | null = null;
    let lastValidationFailure =
      'The response did not match the structured extraction schema.';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        structured = await structureClaims({
          client,
          config,
          draftId,
          documentType,
          rawText,
          provenance,
        });
        break;
      } catch (error) {
        if (error instanceof DocumentProcessingError) {
          lastValidationFailure = error.message;
        } else if (error instanceof z.ZodError) {
          lastValidationFailure = `Schema issues: ${error.issues
            .slice(0, 6)
            .map(
              (issue) =>
                `${issue.path.join('.') || 'response'} (${issue.code})`
            )
            .join(', ')}`;
        }
        // Retry one malformed, source-altering, or structurally invalid response.
      }
    }
    if (!structured) {
      throw new DocumentProcessingError(
        `Structured extraction validation failed after one retry. ${lastValidationFailure}`
      );
    }

    return {
      rawText,
      provenance,
      extractionConfidence: confidenceLabel(averageConfidence),
      transcriptSegments,
      ...structured,
    };
  } catch (error) {
    if (error instanceof DocumentProcessingError) throw error;
    throw new DocumentProcessingError(
      error instanceof Error ? `Document processing failed: ${error.message}` : 'Document processing failed.'
    );
  }
}
