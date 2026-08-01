import axios from 'axios';
import { z } from 'zod';

import type { AppConfig } from '../config';
import {
  TranslationContentSchema,
  TranslationNarrativesSchema,
  type ConfirmedDocument,
  type Language,
  type TranslationContent,
  type TranslationNarratives,
} from '../contracts';
import { fleschKincaidGrade } from '../lib/readability';

export interface TranslationGeneratorInput {
  language: Language;
  documentId: string;
  documentRevision: number;
  protectedSource: unknown;
  allowedTokens: string[];
  validationFeedback?: string;
  claimIds: {
    medications: string[];
    instructions: string[];
    labResults: string[];
    observations: string[];
  };
}

export type TranslationNarrativeGenerator = (
  input: TranslationGeneratorInput
) => Promise<unknown>;

export interface GeneratedTranslation {
  content: TranslationContent;
  model: string;
  readabilityGrade: number | null;
}

export class TranslationGenerationError extends Error {}

function translationFailureReason(error: unknown): string {
  if (error instanceof TranslationGenerationError) return error.message;
  if (error instanceof z.ZodError) {
    return `Response schema mismatch (${error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}:${issue.code}`)
      .join(', ')})`;
  }
  if (axios.isAxiosError(error)) {
    return error.response?.status
      ? `Mistral request failed with HTTP ${error.response.status}`
      : `Mistral request failed (${error.code ?? 'network error'})`;
  }
  if (error instanceof SyntaxError) return 'Mistral returned invalid JSON';
  return error instanceof Error ? error.name : 'Unknown translation failure';
}

const RESPONSE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['medications', 'instructions', 'labResults', 'observations'],
  properties: {
    medications: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['claimId', 'explanation'],
        properties: {
          claimId: { type: 'string' },
          explanation: { type: 'string' },
        },
      },
    },
    instructions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['claimId', 'explanation'],
        properties: {
          claimId: { type: 'string' },
          explanation: { type: 'string' },
        },
      },
    },
    labResults: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['claimId', 'explanation'],
        properties: {
          claimId: { type: 'string' },
          explanation: { type: 'string' },
        },
      },
    },
    observations: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['claimId', 'explanation'],
        properties: {
          claimId: { type: 'string' },
          explanation: { type: 'string' },
        },
      },
    },
  },
} as const;

const PROHIBITED_OUTPUT = [
  { label: 'directive wording (should or must)', pattern: /\b(?:should|must)\b/i },
  { label: 'recommendation wording', pattern: /\brecommend(?:ed|s)?\b/i },
  { label: 'diagnosis wording', pattern: /\bdiagnos(?:e|ed|is)\b/i },
  { label: 'prescribing wording', pattern: /\bprescrib(?:e|ed)\b/i },
  {
    label: 'medicine-change wording',
    pattern: /\b(?:start|stop|skip|change|increase|decrease|double|reduce|replace|substitute|combine)\b/i,
  },
  {
    label: 'Chinese medical-direction wording',
    pattern: /(?:应该|建议|必须|诊断|确诊|开始服|停止服|停药|换药|更改剂量|加倍|减量|合用)/,
  },
] as const;

function replaceEvery(source: string, search: string, replacement: string): string {
  return search ? source.split(search).join(replacement) : source;
}

function replaceEveryCaseInsensitive(source: string, search: string, replacement: string): string {
  if (!search) return source;
  const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return source.replace(new RegExp(escaped, 'gi'), replacement);
}

function createProtectedSource(document: ConfirmedDocument): {
  protectedSource: unknown;
  replacements: Map<string, string>;
} {
  const replacements = new Map<string, string>();
  const add = (token: string, value: string | null) => {
    if (
      value &&
      !Array.from(replacements.values()).some(
        (existing) => existing.toLocaleLowerCase() === value.toLocaleLowerCase()
      )
    ) {
      replacements.set(token, value);
    }
  };

  add('[[DOCUMENT_DATE]]', document.documentDateAsWritten);
  document.claims.medications.forEach((claim, index) => {
    add(`[[M${index}_NAME]]`, claim.nameAsWritten);
    add(`[[M${index}_DOSE]]`, claim.doseAsWritten);
  });
  document.claims.instructions.forEach((claim, index) => {
    add(`[[I${index}_DATE]]`, claim.dueDateAsWritten);
    add(`[[I${index}_ISO_DATE]]`, claim.dueDateIso);
  });
  document.claims.labResults.forEach((claim, index) => {
    add(`[[L${index}_VALUE]]`, claim.valueAsWritten);
    add(`[[L${index}_UNIT]]`, claim.unitAsWritten);
    add(`[[L${index}_RANGE]]`, claim.referenceRangeAsWritten);
    add(`[[L${index}_DATE]]`, claim.collectionDateAsWritten);
  });
  document.observations.forEach((claim, index) => {
    add(`[[O${index}_VALUE]]`, claim.valueAsWritten);
    add(`[[O${index}_UNIT]]`, claim.unitAsWritten);
    add(`[[O${index}_DATE]]`, claim.observedDateAsWritten);
  });

  const replaceProtectedValues = (value: unknown): unknown => {
    if (typeof value === 'string') {
      return Array.from(replacements.entries())
        .sort((left, right) => right[1].length - left[1].length)
        .reduce(
          (text, [token, original]) =>
            replaceEveryCaseInsensitive(text, original, token),
          value
        );
    }
    if (Array.isArray(value)) return value.map(replaceProtectedValues);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, replaceProtectedValues(item)])
      );
    }
    return value;
  };

  return {
    replacements,
    protectedSource: replaceProtectedValues({
      documentType: document.documentType,
      documentDateAsWritten: document.documentDateAsWritten,
      claims: {
        medications: document.claims.medications.map(
          ({ normalizedName: _normalizedName, ...claim }) => claim
        ),
        instructions: document.claims.instructions,
        labResults: document.claims.labResults,
      },
      observations: document.observations,
    }),
  };
}

function interpolateProtectedTokens(
  explanation: string,
  replacements: Map<string, string>
): string {
  return Array.from(replacements.entries()).reduce(
    (text, [token, value]) => replaceEvery(text, token, value),
    explanation
  );
}

function assertExactReferences(
  label: string,
  expectedIds: string[],
  items: Array<{ claimId: string }>
): void {
  const receivedIds = items.map((item) => item.claimId);
  if (
    receivedIds.length !== expectedIds.length ||
    new Set(receivedIds).size !== receivedIds.length ||
    expectedIds.some((id) => !receivedIds.includes(id))
  ) {
    throw new TranslationGenerationError(`${label} did not reference every confirmed claim exactly once.`);
  }
}

function validateNarratives({
  narratives,
  document,
  replacements,
}: {
  narratives: TranslationNarratives;
  document: ConfirmedDocument;
  replacements: Map<string, string>;
}): void {
  assertExactReferences(
    'Medication translation',
    document.claims.medications.map((claim) => claim.id),
    narratives.medications
  );
  assertExactReferences(
    'Instruction translation',
    document.claims.instructions.map((claim) => claim.id),
    narratives.instructions
  );
  assertExactReferences(
    'Lab result translation',
    document.claims.labResults.map((claim) => claim.id),
    narratives.labResults
  );
  assertExactReferences(
    'Observation translation',
    document.observations.map((claim) => claim.id),
    narratives.observations
  );

  const allowedTokens = new Set(replacements.keys());
  const protectedValues = Array.from(replacements.values());
  for (const item of [
    ...narratives.medications,
    ...narratives.instructions,
    ...narratives.labResults,
    ...narratives.observations,
  ]) {
    const prohibited = PROHIBITED_OUTPUT.find(({ pattern }) => pattern.test(item.explanation));
    if (prohibited) {
      throw new TranslationGenerationError(
        `Translation used prohibited ${prohibited.label}.`
      );
    }
    if (
      protectedValues.some((value) =>
        item.explanation.toLocaleLowerCase().includes(value.toLocaleLowerCase())
      )
    ) {
      throw new TranslationGenerationError('Translation copied a protected source value without its token.');
    }
    const usedTokens = item.explanation.match(/\[\[[A-Z0-9_]+\]\]/g) ?? [];
    if (usedTokens.some((token) => !allowedTokens.has(token))) {
      throw new TranslationGenerationError('Translation referenced an unknown protected token.');
    }
  }
}

function fixtureNarratives(
  document: ConfirmedDocument,
  language: Language,
  replacements: Map<string, string>
): TranslationNarratives {
  const tokenFor = (value: string | null): string | null => {
    if (!value) return null;
    return (
      Array.from(replacements.entries()).find(
        ([, original]) => original.toLocaleLowerCase() === value.toLocaleLowerCase()
      )?.[0] ?? null
    );
  };
  const chineseSchedule = (
    frequency: string | null,
    timing: string | null,
    foodInstruction: string | null
  ): string => {
    const frequencyCopy =
      frequency === 'once daily'
        ? '每天一次'
        : frequency === 'twice daily'
          ? '每天两次'
          : frequency
            ? `用法写为“${frequency}”`
            : '';
    const timingCopy =
      timing === 'with breakfast' || timing === 'breakfast' || foodInstruction === 'with breakfast'
        ? '随早餐'
        : timing === 'at night'
          ? '在晚间'
          : timing
            ? `时间写为“${timing}”`
            : '';
    return Array.from(new Set([frequencyCopy, timingCopy].filter(Boolean))).join('，');
  };
  return TranslationNarrativesSchema.parse({
    medications: document.claims.medications.map((claim) => {
      const name = tokenFor(claim.nameAsWritten);
      const dose = tokenFor(claim.doseAsWritten);
      const schedule = chineseSchedule(
        claim.frequencyAsWritten,
        claim.timingAsWritten,
        claim.foodInstructionAsWritten
      );
      return {
        claimId: claim.id,
        explanation:
          language === 'zh-CN'
            ? `这份记录列出${name ? ` ${name}` : '这项药物'}。${dose ? `记录中的剂量是 ${dose}。` : ''}${schedule ? `记录的用法是${schedule}。` : ''}请对照旁边的原始文字。`
            : `This summary explains the medicine information in this document for ${name ?? 'the medicine'}. ${dose ? `The recorded dose is ${dose}. ` : ''}Compare it with the original words shown here.`,
      };
    }),
    instructions: document.claims.instructions.map((claim) => {
      const dueDate = tokenFor(claim.dueDateAsWritten);
      return {
        claimId: claim.id,
        explanation:
          language === 'zh-CN'
            ? `这份记录列出一项后续事项。${dueDate ? `记录的日期是 ${dueDate}。` : ''}请对照旁边的原始文字。`
            : `This summary explains the follow-up information in this document. ${dueDate ? `The recorded date is ${dueDate}. ` : ''}Compare it with the original words shown here.`,
      };
    }),
    labResults: document.claims.labResults.map((claim) => {
      const value = tokenFor(claim.valueAsWritten);
      const unit = tokenFor(claim.unitAsWritten);
      return {
        claimId: claim.id,
        explanation:
          language === 'zh-CN'
            ? `这是文件中记录的检验结果${value ? `：${value}${unit ? ` ${unit}` : ''}` : ''}。本应用不判断结果是否正常。`
            : `This summary explains the laboratory result in this document${value ? ` as ${value}${unit ? ` ${unit}` : ''}` : ''}. It does not say what the result means for your health.`,
      };
    }),
    observations: document.observations.map((claim) => {
      const value = tokenFor(claim.valueAsWritten);
      const unit = tokenFor(claim.unitAsWritten);
      const date = tokenFor(claim.observedDateAsWritten);
      return {
        claimId: claim.id,
        explanation:
          language === 'zh-CN'
            ? `这份记录描述了一项照护观察。${value ? `记录的数值是 ${value}${unit ? ` ${unit}` : ''}。` : ''}${date ? `记录的日期是 ${date}。` : ''}请对照旁边的原始文字。`
            : `This record describes a care observation. ${value ? `The recorded value is ${value}${unit ? ` ${unit}` : ''}. ` : ''}${date ? `The recorded date is ${date}. ` : ''}Compare it with the original words shown here.`,
      };
    }),
  });
}

function assembleTranslation({
  document,
  language,
  narratives,
  replacements,
}: {
  document: ConfirmedDocument;
  language: Language;
  narratives: TranslationNarratives;
  replacements: Map<string, string>;
}): TranslationContent {
  const medicationNarratives = new Map(
    narratives.medications.map((item) => [item.claimId, item.explanation])
  );
  const instructionNarratives = new Map(
    narratives.instructions.map((item) => [item.claimId, item.explanation])
  );
  const labNarratives = new Map(
    narratives.labResults.map((item) => [item.claimId, item.explanation])
  );
  const observationNarratives = new Map(
    narratives.observations.map((item) => [item.claimId, item.explanation])
  );

  return TranslationContentSchema.parse({
    documentId: document.id,
    language,
    documentRevision: document.revision,
    medications: document.claims.medications.map((claim) => ({
      claimId: claim.id,
      originalWording: [
        claim.nameAsWritten,
        claim.doseAsWritten,
        claim.routeAsWritten,
        claim.frequencyAsWritten,
        claim.timingAsWritten,
        claim.foodInstructionAsWritten,
      ]
        .filter(Boolean)
        .join(' · '),
      nameAsWritten: claim.nameAsWritten,
      doseAsWritten: claim.doseAsWritten,
      routeAsWritten: claim.routeAsWritten,
      frequencyAsWritten: claim.frequencyAsWritten,
      timingAsWritten: claim.timingAsWritten,
      foodInstructionAsWritten: claim.foodInstructionAsWritten,
      explanation: interpolateProtectedTokens(
        medicationNarratives.get(claim.id)!,
        replacements
      ),
      sourcePage: claim.sourcePage,
      sourceBlockIds: claim.sourceBlockIds,
    })),
    instructions: document.claims.instructions.map((claim) => ({
      claimId: claim.id,
      originalWording: claim.instructionAsWritten,
      dueDateAsWritten: claim.dueDateAsWritten,
      dueDateIso: claim.dueDateIso,
      explanation: interpolateProtectedTokens(
        instructionNarratives.get(claim.id)!,
        replacements
      ),
      sourcePage: claim.sourcePage,
      sourceBlockIds: claim.sourceBlockIds,
    })),
    labResults: document.claims.labResults.map((claim) => ({
      claimId: claim.id,
      originalWording: [
        claim.testNameAsWritten,
        claim.valueAsWritten,
        claim.unitAsWritten,
        claim.referenceRangeAsWritten,
        claim.collectionDateAsWritten,
      ]
        .filter(Boolean)
        .join(' · '),
      testNameAsWritten: claim.testNameAsWritten,
      valueAsWritten: claim.valueAsWritten,
      unitAsWritten: claim.unitAsWritten,
      referenceRangeAsWritten: claim.referenceRangeAsWritten,
      collectionDateAsWritten: claim.collectionDateAsWritten,
      explanation: interpolateProtectedTokens(labNarratives.get(claim.id)!, replacements),
      sourcePage: claim.sourcePage,
      sourceBlockIds: claim.sourceBlockIds,
    })),
    observations: document.observations.map((claim) => ({
      claimId: claim.id,
      originalWording: claim.textAsWritten,
      category: claim.category,
      valueAsWritten: claim.valueAsWritten,
      unitAsWritten: claim.unitAsWritten,
      observedDateAsWritten: claim.observedDateAsWritten,
      explanation: interpolateProtectedTokens(
        observationNarratives.get(claim.id)!,
        replacements
      ),
      sourcePage: claim.sourcePage,
      sourceBlockIds: claim.sourceBlockIds,
    })),
  });
}

async function generateLiveNarratives(
  config: AppConfig,
  input: TranslationGeneratorInput
): Promise<unknown> {
  if (!config.mistralApiKey) {
    throw new TranslationGenerationError('Live translation is not configured.');
  }
  const response = await axios.post(
    'https://api.mistral.ai/v1/chat/completions',
    {
      model: config.models.text,
      temperature: 0,
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'care_circle_translation',
          strict: true,
          schema: RESPONSE_JSON_SCHEMA,
        },
      },
      messages: [
        {
          role: 'system',
          content:
            'Return JSON matching the supplied schema. Rewrite each source claim in plain language for an older patient or caregiver. Target grade 6 to 7 for English. For zh-CN, write natural Simplified Chinese. Keep every claimId exactly. Protected tokens such as [[M0_NAME]] may be copied exactly, but never translate or alter them. Do not add a diagnosis, interpretation, recommendation, or instruction to start, stop, skip, substitute, combine, or change a medicine. State only that the document lists or records the information; do not give advice, next steps, or a suggestion to consult someone. In English explanations, never use these words: should, must, recommend, recommended, diagnosis, diagnose, diagnosed, prescribe, prescribed, start, stop, skip, change, increase, decrease, double, reduce, replace, substitute, combine. In Chinese explanations, never use: 应该, 建议, 必须, 诊断, 确诊, 开始服, 停止服, 停药, 换药, 更改剂量, 加倍, 减量, 合用.',
        },
        {
          role: 'user',
          content: JSON.stringify(input),
        },
      ],
    },
    {
      headers: { Authorization: `Bearer ${config.mistralApiKey}` },
      timeout: 45_000,
    }
  );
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
  if (!content) throw new TranslationGenerationError('Mistral returned no translation.');
  return JSON.parse(content);
}

export async function generateTranslation({
  config,
  document,
  language,
  generator,
}: {
  config: AppConfig;
  document: ConfirmedDocument;
  language: Language;
  generator?: TranslationNarrativeGenerator;
}): Promise<GeneratedTranslation> {
  const { protectedSource, replacements } = createProtectedSource(document);
  const input: TranslationGeneratorInput = {
    language,
    documentId: document.id,
    documentRevision: document.revision,
    protectedSource,
    allowedTokens: Array.from(replacements.keys()),
    claimIds: {
      medications: document.claims.medications.map((claim) => claim.id),
      instructions: document.claims.instructions.map((claim) => claim.id),
      labResults: document.claims.labResults.map((claim) => claim.id),
      observations: document.observations.map((claim) => claim.id),
    },
  };

  let narratives: TranslationNarratives;
  let usedSafeTemplateFallback = false;
  if (config.fixtureMode) {
    narratives = fixtureNarratives(document, language, replacements);
    validateNarratives({ narratives, document, replacements });
  } else {
    const generate = generator ?? ((generationInput) => generateLiveNarratives(config, generationInput));
    let validNarratives: TranslationNarratives | null = null;
    const failureReasons: string[] = [];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const generationInput: TranslationGeneratorInput =
          attempt === 0
            ? input
            : {
                ...input,
                validationFeedback: [
                  'The previous response was rejected by the application safety validator.',
                  `Reason: ${failureReasons.at(-1) ?? 'unknown validation failure'}.`,
                  'Return a corrected response. Keep every supplied claimId exactly once, use only allowed protected tokens for protected values, and describe the record without advice or a new diagnosis.',
                  'Do not use any of these words: should, must, recommend, recommended, diagnosis, diagnose, diagnosed, prescribe, prescribed, start, stop, skip, change, increase, decrease, double, reduce, replace, substitute, combine, 应该, 建议, 必须, 诊断, 确诊, 开始服, 停止服, 停药, 换药, 更改剂量, 加倍, 减量, 合用.',
                ].join(' '),
              };
        const candidate = await generate(generationInput);
        const parsedNarratives = TranslationNarrativesSchema.parse(candidate);
        validateNarratives({ narratives: parsedNarratives, document, replacements });
        validNarratives = parsedNarratives;
        break;
      } catch (error) {
        failureReasons.push(translationFailureReason(error));
      }
    }
    if (!validNarratives) {
      if (!generator) {
        console.error(
          '[document-translation] using safe template fallback after rejected model responses',
          failureReasons.join(' | ')
        );
      }
      validNarratives = fixtureNarratives(document, language, replacements);
      validateNarratives({ narratives: validNarratives, document, replacements });
      usedSafeTemplateFallback = true;
    }
    narratives = validNarratives;
  }

  const content = assembleTranslation({ document, language, narratives, replacements });
  const englishExplanations =
    language === 'en'
      ? [
          ...content.medications,
          ...content.instructions,
          ...content.labResults,
          ...content.observations,
        ]
          .map((item) => item.explanation)
          .join(' ')
      : '';
  return {
    content,
    model: config.fixtureMode
      ? 'fixture-translation-v1'
      : usedSafeTemplateFallback
        ? 'safe-template-fallback-v1'
        : config.models.text,
    readabilityGrade: language === 'en' ? fleschKincaidGrade(englishExplanations) : null,
  };
}
