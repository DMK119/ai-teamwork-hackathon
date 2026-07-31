import axios, { type AxiosInstance } from 'axios';
import { z } from 'zod';

import type { AppConfig } from '../config';
import {
  ClaimSetSchema,
  type ClaimSet,
  type Confidence,
  type DocumentType,
  type Provenance,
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

const StructuredExtractionSchema = z
  .object({
    claims: ClaimSetSchema,
    uncertainSpans: z.array(UncertainSpanSchema),
  })
  .strict();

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

async function addVisibleLabelContext({
  client,
  config,
  buffer,
  mimeType,
  rawText,
}: {
  client: AxiosInstance;
  config: AppConfig;
  buffer: Buffer;
  mimeType: string;
  rawText: string;
}): Promise<string> {
  const response = await client.post('/v1/chat/completions', {
    model: config.models.vision,
    messages: [
      {
        role: 'system',
        content:
          'Transcribe only wording visibly printed on this medicine label. Never identify a medicine from pill colour, shape, container appearance, or other visual similarity. Mark unclear characters with a question mark.',
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `OCR text for comparison:\n${rawText}\n\nReturn only additional or corrected visible label wording.`,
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

  return content ? `${rawText}\n\nVisible label cross-check:\n${content}` : rawText;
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
}): Promise<Pick<ProcessedDocument, 'claims' | 'uncertainSpans'>> {
  const response = await client.post('/v1/chat/completions', {
    model: config.models.text,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          'Extract only explicit source claims. Return strict JSON with exactly two keys: claims and uncertainSpans. claims must contain medications, instructions, and labResults arrays matching the supplied contract. Use source wording verbatim. Never infer medicine identity from appearance, never guess unclear characters, and never add advice, a diagnosis, or a dose. IDs must be unique strings. sourcePage is zero-based. sourceBlockIds may only use supplied block IDs. Mark every unclear field in uncertainSpans with resolved=false.',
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
                nameAsWritten: 'string',
                normalizedName: 'lowercase string or null',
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
  ].flatMap((claim) => claim.sourceBlockIds);
  if (sourceIds.some((sourceId) => !knownBlockIds.has(sourceId))) {
    throw new DocumentProcessingError('Structured extraction referenced an unknown source block.');
  }

  return {
    uncertainSpans: structured.uncertainSpans,
    claims: ClaimSetSchema.parse({
      medications: structured.claims.medications.map((claim, index) => ({
        ...claim,
        id: `${draftId}-med-${index + 1}`,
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
  };
}

export async function processDocument({
  config,
  buffer,
  mimeType,
  documentType,
  draftId,
}: {
  config: AppConfig;
  buffer: Buffer;
  mimeType: string;
  documentType: DocumentType;
  draftId: string;
}): Promise<ProcessedDocument> {
  if (config.fixtureMode) {
    const fixture = findFixtureDocument(buffer, draftId);
    if (fixture) return fixture;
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

    if (mimeType === 'application/pdf') {
      rawText = await extractPdfText(buffer);
    } else if (
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      rawText = await extractDocxText(buffer);
    }

    if (rawText.trim().length < 40) {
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
      documentType === 'pill_bottle_label' &&
      mimeType.startsWith('image/') &&
      (averageConfidence === null || averageConfidence < 0.9 || rawText.length < 120)
    ) {
      rawText = await addVisibleLabelContext({ client, config, buffer, mimeType, rawText });
    }

    const structured = await structureClaims({
      client,
      config,
      draftId,
      documentType,
      rawText,
      provenance,
    });

    return {
      rawText,
      provenance,
      extractionConfidence: confidenceLabel(averageConfidence),
      ...structured,
    };
  } catch (error) {
    if (error instanceof DocumentProcessingError) throw error;
    throw new DocumentProcessingError(
      error instanceof Error ? `Document processing failed: ${error.message}` : 'Document processing failed.'
    );
  }
}
