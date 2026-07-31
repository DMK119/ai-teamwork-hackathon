import { z } from 'zod';

export const CareModeSchema = z.enum(['self', 'caregiver']);
export const ActorTypeSchema = z.enum(['self', 'caregiver', 'demo_system']);
export const LanguageSchema = z.enum(['en', 'zh-CN']);
export const DocumentTypeSchema = z.enum([
  'after_visit_summary',
  'discharge_summary',
  'prescription_label',
  'pill_bottle_label',
  'laboratory_result',
  'referral_follow_up',
  'other',
]);
export const DocumentStatusSchema = z.enum(['draft', 'confirmed']);
export const DraftProcessingStatusSchema = z.enum(['processing', 'ready', 'error']);
export const ConfidenceSchema = z.enum(['high', 'medium', 'low', 'uncertain']);
export const MedicationStatusSchema = z.enum(['start', 'continue', 'stop', 'unclear']);
export const InstructionCategorySchema = z.enum([
  'medication',
  'monitoring',
  'appointment',
  'test',
  'referral',
  'other',
]);
export const InstructionStateSchema = z.enum(['planned', 'completed', 'cancelled', 'unclear']);
export const ReconciliationFlagTypeSchema = z.enum([
  'different_dose',
  'different_frequency',
  'conflicting_timing',
  'start_stop_conflict',
  'possible_duplicate',
  'possible_interaction',
  'missing_follow_up',
  'unclear_source',
]);
export const ReconciliationFlagStatusSchema = z.enum(['open', 'reviewed', 'dismissed']);
export const ReviewPrioritySchema = z.enum(['high', 'medium', 'low']);

export const BoundingBoxSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    width: z.number().nonnegative(),
    height: z.number().nonnegative(),
  })
  .strict();

export const ProvenanceSchema = z
  .object({
    page: z.number().int().nonnegative().nullable(),
    blockId: z.string().min(1).nullable(),
    text: z.string(),
    confidence: z.number().min(0).max(1).nullable(),
    boundingBox: BoundingBoxSchema.nullable(),
  })
  .strict();

export const UncertainSpanSchema = z
  .object({
    fieldPath: z.string().min(1),
    textAsRead: z.string(),
    reason: z.string().min(1),
    sourcePage: z.number().int().nonnegative().nullable(),
    sourceBlockIds: z.array(z.string()),
    resolved: z.boolean().default(false),
  })
  .strict();

const SourceFields = {
  confidence: ConfidenceSchema,
  sourcePage: z.number().int().nonnegative().nullable(),
  sourceBlockIds: z.array(z.string()),
};

export const MedicationClaimSchema = z
  .object({
    id: z.string().min(1),
    nameAsWritten: z.string().min(1),
    normalizedName: z.string().nullable(),
    doseAsWritten: z.string().nullable(),
    routeAsWritten: z.string().nullable(),
    frequencyAsWritten: z.string().nullable(),
    timingAsWritten: z.string().nullable(),
    foodInstructionAsWritten: z.string().nullable(),
    status: MedicationStatusSchema,
    indicationAsWritten: z.string().nullable(),
    prescriberAsWritten: z.string().nullable(),
    ...SourceFields,
  })
  .strict();

export const CareInstructionClaimSchema = z
  .object({
    id: z.string().min(1),
    instructionAsWritten: z.string().min(1),
    category: InstructionCategorySchema,
    state: InstructionStateSchema,
    dueDateAsWritten: z.string().nullable(),
    dueDateIso: z.string().date().nullable(),
    responsiblePartyAsWritten: z.string().nullable(),
    ...SourceFields,
  })
  .strict();

export const LabResultClaimSchema = z
  .object({
    id: z.string().min(1),
    testNameAsWritten: z.string().min(1),
    valueAsWritten: z.string().min(1),
    unitAsWritten: z.string().nullable(),
    referenceRangeAsWritten: z.string().nullable(),
    collectionDateAsWritten: z.string().nullable(),
    ...SourceFields,
  })
  .strict();

export const ClaimSetSchema = z
  .object({
    medications: z.array(MedicationClaimSchema),
    instructions: z.array(CareInstructionClaimSchema),
    labResults: z.array(LabResultClaimSchema),
  })
  .strict();

export const DocumentMetadataSchema = z
  .object({
    documentType: DocumentTypeSchema,
    providerAsWritten: z.string().trim().min(1).max(160).nullable(),
    specialtyAsWritten: z.string().trim().min(1).max(160).nullable(),
    documentDateAsWritten: z.string().trim().min(1).max(80).nullable(),
  })
  .strict();

export const IngestDocumentFieldsSchema = DocumentMetadataSchema.extend({
  caseId: z.string().min(1),
  actorType: ActorTypeSchema.default('self'),
}).strict();

export const DocumentDraftSchema = DocumentMetadataSchema.extend({
  id: z.string().min(1),
  caseId: z.string().min(1),
  processingStatus: DraftProcessingStatusSchema,
  originalFilename: z.string().min(1),
  mimeType: z.string().min(1),
  sourceFileUrl: z.string().min(1),
  rawText: z.string(),
  extractionConfidence: ConfidenceSchema,
  uncertainSpans: z.array(UncertainSpanSchema),
  provenance: z.array(ProvenanceSchema),
  proposedClaims: ClaimSetSchema,
  processingError: z.string().nullable(),
  expiresAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
}).strict();

export const ResolvedUncertaintySchema = z
  .object({
    fieldPath: z.string().min(1),
    correctedValue: z.string().trim().min(1).max(500),
  })
  .strict();

export const ConfirmDraftRequestSchema = z
  .object({
    actorType: ActorTypeSchema.default('self'),
    metadata: DocumentMetadataSchema,
    claims: ClaimSetSchema,
    resolvedUncertainties: z.array(ResolvedUncertaintySchema),
  })
  .strict();

export const ConfirmedDocumentSchema = DocumentMetadataSchema.extend({
  id: z.string().min(1),
  caseId: z.string().min(1),
  originalFilename: z.string().min(1),
  mimeType: z.string().min(1),
  sourceFileUrl: z.string().min(1),
  rawText: z.string(),
  extractionConfidence: ConfidenceSchema,
  provenance: z.array(ProvenanceSchema),
  revision: z.number().int().positive(),
  confirmedAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  claims: ClaimSetSchema,
}).strict();

export const TranslationRequestSchema = z
  .object({
    language: LanguageSchema,
  })
  .strict();

export const TranslationNarrativeSchema = z
  .object({
    claimId: z.string().min(1),
    explanation: z.string().trim().min(1).max(700),
  })
  .strict();

export const TranslationNarrativesSchema = z
  .object({
    medications: z.array(TranslationNarrativeSchema),
    instructions: z.array(TranslationNarrativeSchema),
    labResults: z.array(TranslationNarrativeSchema),
  })
  .strict();

const TranslationSourceFields = {
  sourcePage: z.number().int().nonnegative().nullable(),
  sourceBlockIds: z.array(z.string()),
};

export const MedicationTranslationSchema = z
  .object({
    claimId: z.string().min(1),
    originalWording: z.string().min(1),
    nameAsWritten: z.string().min(1),
    doseAsWritten: z.string().nullable(),
    routeAsWritten: z.string().nullable(),
    frequencyAsWritten: z.string().nullable(),
    timingAsWritten: z.string().nullable(),
    foodInstructionAsWritten: z.string().nullable(),
    explanation: z.string().min(1),
    ...TranslationSourceFields,
  })
  .strict();

export const InstructionTranslationSchema = z
  .object({
    claimId: z.string().min(1),
    originalWording: z.string().min(1),
    dueDateAsWritten: z.string().nullable(),
    dueDateIso: z.string().date().nullable(),
    explanation: z.string().min(1),
    ...TranslationSourceFields,
  })
  .strict();

export const LabResultTranslationSchema = z
  .object({
    claimId: z.string().min(1),
    originalWording: z.string().min(1),
    testNameAsWritten: z.string().min(1),
    valueAsWritten: z.string().min(1),
    unitAsWritten: z.string().nullable(),
    referenceRangeAsWritten: z.string().nullable(),
    collectionDateAsWritten: z.string().nullable(),
    explanation: z.string().min(1),
    ...TranslationSourceFields,
  })
  .strict();

export const TranslationContentSchema = z
  .object({
    documentId: z.string().min(1),
    language: LanguageSchema,
    documentRevision: z.number().int().positive(),
    medications: z.array(MedicationTranslationSchema),
    instructions: z.array(InstructionTranslationSchema),
    labResults: z.array(LabResultTranslationSchema),
  })
  .strict();

export const TranslationRecordSchema = z
  .object({
    id: z.string().min(1),
    documentId: z.string().min(1),
    language: LanguageSchema,
    documentRevision: z.number().int().positive(),
    content: TranslationContentSchema,
    model: z.string().min(1),
    readabilityGrade: z.number().finite().nullable(),
    createdAt: z.string().datetime(),
    cached: z.boolean(),
  })
  .strict();

export const CaseSchema = z
  .object({
    id: z.string().min(1),
    demoKey: z.string().min(1),
    displayName: z.string().min(1),
    description: z.string(),
    preferredLanguage: LanguageSchema,
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    documentCount: z.number().int().nonnegative(),
    medicationCount: z.number().int().nonnegative(),
    openFlagCount: z.number().int().nonnegative(),
  })
  .strict();

export const ApiErrorSchema = z
  .object({
    error: z
      .object({
        code: z.string().min(1),
        message: z.string().min(1),
        retryable: z.boolean(),
      })
      .strict(),
  })
  .strict();

export type CareMode = z.infer<typeof CareModeSchema>;
export type ActorType = z.infer<typeof ActorTypeSchema>;
export type Language = z.infer<typeof LanguageSchema>;
export type DocumentType = z.infer<typeof DocumentTypeSchema>;
export type Confidence = z.infer<typeof ConfidenceSchema>;
export type Provenance = z.infer<typeof ProvenanceSchema>;
export type UncertainSpan = z.infer<typeof UncertainSpanSchema>;
export type MedicationClaim = z.infer<typeof MedicationClaimSchema>;
export type CareInstructionClaim = z.infer<typeof CareInstructionClaimSchema>;
export type LabResultClaim = z.infer<typeof LabResultClaimSchema>;
export type ClaimSet = z.infer<typeof ClaimSetSchema>;
export type CareCase = z.infer<typeof CaseSchema>;
export type DocumentMetadata = z.infer<typeof DocumentMetadataSchema>;
export type IngestDocumentFields = z.infer<typeof IngestDocumentFieldsSchema>;
export type DocumentDraft = z.infer<typeof DocumentDraftSchema>;
export type ConfirmDraftRequest = z.infer<typeof ConfirmDraftRequestSchema>;
export type ConfirmedDocument = z.infer<typeof ConfirmedDocumentSchema>;
export type TranslationNarratives = z.infer<typeof TranslationNarrativesSchema>;
export type TranslationContent = z.infer<typeof TranslationContentSchema>;
export type TranslationRecord = z.infer<typeof TranslationRecordSchema>;
