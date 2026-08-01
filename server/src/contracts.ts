import { z } from 'zod';

export const CareModeSchema = z.enum(['self', 'caregiver', 'specialist']);
export const ActorTypeSchema = z.enum(['self', 'caregiver', 'specialist', 'demo_system']);
export const DisciplineSchema = z.enum([
  'registered_nurse',
  'physiotherapy',
  'dietetics',
  'general_practice',
  'pharmacy',
  'coordinator',
]);
export const LanguageSchema = z.enum(['en', 'zh-CN']);
export const CaptureKindSchema = z.enum(['photo', 'document', 'voice', 'typed']);
export const CaptureContextSchema = z.enum([
  'handwritten_note',
  'medication_chart',
  'whiteboard',
  'care_document',
  'voice_memo',
  'typed_observation',
]);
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
export const ObservationCategorySchema = z.enum([
  'medication',
  'nutrition_weight',
  'mobility_falls',
  'symptoms_general',
  'tests_monitoring',
  'appointments_referrals',
  'care_instruction',
]);
export const ReconciliationFlagTypeSchema = z.enum([
  'different_dose',
  'different_frequency',
  'conflicting_timing',
  'start_stop_conflict',
  'possible_duplicate',
  'possible_interaction',
  'missing_follow_up',
  'weight_loss_without_follow_up',
  'mobility_without_physio_response',
  'conflicting_dietary_instruction',
  'unacknowledged_action',
  'unclear_source',
]);
export const ReconciliationFlagStatusSchema = z.enum(['open', 'reviewed', 'dismissed']);
export const ReviewPrioritySchema = z.enum(['high', 'medium', 'low']);
export const ConferenceStatusSchema = z.enum(['draft', 'processed', 'confirmed']);
export const ConferenceNoteKindSchema = z.enum(['typed', 'voice']);
export const ActionItemStatusSchema = z.enum([
  'open',
  'acknowledged',
  'completed',
  'cancelled',
]);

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

export const TranscriptSegmentSchema = z
  .object({
    id: z.string().min(1),
    startSeconds: z.number().nonnegative(),
    endSeconds: z.number().positive(),
    text: z.string(),
    confidence: z.number().min(0).max(1).nullable(),
  })
  .strict()
  .refine((segment) => segment.endSeconds >= segment.startSeconds, {
    message: 'Transcript segment end must not precede its start.',
  });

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

export const ConferenceDecisionProposalSchema = z
  .object({
    id: z.string().min(1),
    decisionAsWritten: z.string().trim().min(1).max(2_000),
    sourceDiscussionItemId: z.string().trim().min(1).max(200).nullable(),
    sourceDiscussionItemLabelAsWritten: z.string().trim().min(1).max(500).nullable(),
  })
  .strict();

export const ConferenceActionProposalSchema = z
  .object({
    id: z.string().min(1),
    actionAsWritten: z.string().trim().min(1).max(2_000),
    responsibleDiscipline: DisciplineSchema.nullable(),
    responsiblePersonAsWritten: z.string().trim().min(1).max(200).nullable(),
    dueDateAsWritten: z.string().trim().min(1).max(100).nullable(),
    dueDateIso: z.string().date().nullable(),
    sourceDiscussionItemId: z.string().trim().min(1).max(200).nullable(),
    sourceDiscussionItemLabelAsWritten: z.string().trim().min(1).max(500).nullable(),
  })
  .strict();

export const ConferenceProcessFieldsSchema = z
  .object({
    noteKind: ConferenceNoteKindSchema,
    typedNotes: z.string().trim().min(1).max(20_000).nullable(),
    mediaDurationSeconds: z.coerce.number().positive().max(60).nullable(),
  })
  .strict()
  .superRefine((fields, context) => {
    if (fields.noteKind === 'typed' && !fields.typedNotes) {
      context.addIssue({
        code: 'custom',
        path: ['typedNotes'],
        message: 'Typed conference notes are required.',
      });
    }
    if (fields.noteKind === 'voice' && fields.typedNotes) {
      context.addIssue({
        code: 'custom',
        path: ['typedNotes'],
        message: 'Voice notes cannot also contain typed notes.',
      });
    }
  });

export const StartConferenceRequestSchema = z
  .object({
    briefingPackId: z.string().min(1).nullable().optional(),
  })
  .strict();

export const ConfirmConferenceRequestSchema = z
  .object({
    correctedNotes: z.string().trim().min(1).max(20_000),
    decisions: z.array(ConferenceDecisionProposalSchema).max(30),
    actionItems: z.array(ConferenceActionProposalSchema).max(30),
    resolvedUncertainties: z.array(
      z
        .object({
          fieldPath: z.string().min(1),
          correctedValue: z.string().trim().min(1).max(20_000),
        })
        .strict()
    ),
  })
  .strict();

export const UpdateActionItemSchema = z
  .object({
    status: ActionItemStatusSchema,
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

export const ObservationClaimSchema = z
  .object({
    id: z.string().min(1),
    category: ObservationCategorySchema,
    textAsWritten: z.string().min(1),
    valueAsWritten: z.string().nullable(),
    unitAsWritten: z.string().nullable(),
    observedDateAsWritten: z.string().nullable(),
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
  residentId: z.string().min(1),
  captureKind: CaptureKindSchema,
  captureContext: CaptureContextSchema,
  mediaDurationSeconds: z.coerce.number().positive().nullable(),
  typedText: z.string().trim().min(1).max(5_000).nullable(),
})
  .strict()
  .superRefine((fields, context) => {
    const validContext =
      (fields.captureKind === 'photo' &&
        ['handwritten_note', 'medication_chart', 'whiteboard'].includes(
          fields.captureContext
        )) ||
      (fields.captureKind === 'document' && fields.captureContext === 'care_document') ||
      (fields.captureKind === 'voice' && fields.captureContext === 'voice_memo') ||
      (fields.captureKind === 'typed' && fields.captureContext === 'typed_observation');
    if (!validContext) {
      context.addIssue({
        code: 'custom',
        path: ['captureContext'],
        message: 'Capture context does not match capture kind.',
      });
    }
  });

export const DocumentDraftSchema = DocumentMetadataSchema.extend({
  id: z.string().min(1),
  residentId: z.string().min(1),
  createdByActorId: z.string().min(1),
  discipline: DisciplineSchema.nullable(),
  captureKind: CaptureKindSchema,
  captureContext: CaptureContextSchema,
  mediaDurationSeconds: z.number().positive().nullable(),
  transcriptSegments: z.array(TranscriptSegmentSchema),
  processingStatus: DraftProcessingStatusSchema,
  originalFilename: z.string().min(1),
  mimeType: z.string().min(1),
  sourceFileUrl: z.string().min(1),
  rawText: z.string(),
  extractionConfidence: ConfidenceSchema,
  uncertainSpans: z.array(UncertainSpanSchema),
  provenance: z.array(ProvenanceSchema),
  proposedClaims: ClaimSetSchema,
  proposedObservations: z.array(ObservationClaimSchema),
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
    correctedRawText: z.string().trim().min(1).max(50_000),
    metadata: DocumentMetadataSchema,
    claims: ClaimSetSchema,
    observations: z.array(ObservationClaimSchema),
    resolvedUncertainties: z.array(ResolvedUncertaintySchema),
  })
  .strict();

export const ConfirmedDocumentSchema = DocumentMetadataSchema.extend({
  id: z.string().min(1),
  residentId: z.string().min(1),
  createdByActorId: z.string().min(1),
  confirmedByActorId: z.string().min(1),
  discipline: DisciplineSchema.nullable(),
  captureKind: CaptureKindSchema,
  captureContext: CaptureContextSchema,
  mediaDurationSeconds: z.number().positive().nullable(),
  transcriptSegments: z.array(TranscriptSegmentSchema),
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
  observations: z.array(ObservationClaimSchema),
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
    observations: z.array(TranslationNarrativeSchema).default([]),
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

export const ObservationTranslationSchema = z
  .object({
    claimId: z.string().min(1),
    originalWording: z.string().min(1),
    category: ObservationCategorySchema,
    valueAsWritten: z.string().nullable(),
    unitAsWritten: z.string().nullable(),
    observedDateAsWritten: z.string().nullable(),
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
    observations: z.array(ObservationTranslationSchema),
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

export const InteractionRuleSchema = z
  .object({
    id: z.string().min(1),
    medicineA: z.string().min(1),
    medicineB: z.string().min(1),
    explanation: z.string().min(1),
    sourceTitle: z.string().min(1),
    sourceUrl: z.string().url(),
    sourceVersion: z.string().min(1),
    reviewedAt: z.string().date(),
  })
  .strict();

export const ReconciliationEvidenceSchema = z
  .object({
    documentId: z.string().min(1),
    claimId: z.string().min(1),
    discipline: DisciplineSchema.nullable(),
    originalWording: z.string().min(1),
    sourcePage: z.number().int().nonnegative().nullable(),
    sourceBlockIds: z.array(z.string()),
  })
  .strict();

export const ReconciliationFlagSchema = z
  .object({
    id: z.string().min(1),
    runId: z.string().min(1),
    residentId: z.string().min(1),
    type: ReconciliationFlagTypeSchema,
    reviewPriority: ReviewPrioritySchema,
    headline: z.string().min(1),
    explanation: z.string().min(1),
    questionToAsk: z.string().min(1),
    documentIds: z.array(z.string().min(1)).min(1),
    claimIds: z.array(z.string().min(1)).min(1),
    evidence: z.array(ReconciliationEvidenceSchema).min(1),
    interactionRuleId: z.string().min(1).nullable(),
    interactionRule: InteractionRuleSchema.nullable(),
    status: ReconciliationFlagStatusSchema,
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export const UpdateReconciliationFlagSchema = z
  .object({
    status: ReconciliationFlagStatusSchema,
  })
  .strict();

export const ReconciliationRunSchema = z
  .object({
    id: z.string().min(1),
    residentId: z.string().min(1),
    inputDocumentIds: z.array(z.string().min(1)).min(1),
    model: z.string().min(1),
    evaluationDate: z.string().date(),
    createdAt: z.string().datetime(),
    flags: z.array(ReconciliationFlagSchema),
  })
  .strict();

export const DocumentedMedicationSchema = z
  .object({
    claimId: z.string().min(1),
    documentId: z.string().min(1),
    nameAsWritten: z.string().min(1),
    normalizedName: z.string().min(1),
    doseAsWritten: z.string().nullable(),
    frequencyAsWritten: z.string().nullable(),
    status: MedicationStatusSchema,
    sourcePage: z.number().int().nonnegative().nullable(),
    sourceBlockIds: z.array(z.string()),
  })
  .strict();

export const ChecklistItemSchema = z
  .object({
    id: z.string().min(1),
    claimId: z.string().min(1),
    documentId: z.string().min(1),
    text: z.string().min(1),
    category: InstructionCategorySchema,
    dueDateAsWritten: z.string().nullable(),
    dueDateIso: z.string().date().nullable(),
    sourcePage: z.number().int().nonnegative().nullable(),
    sourceBlockIds: z.array(z.string()),
  })
  .strict();

export const ResidentSummarySchema = z
  .object({
    residentId: z.string().min(1),
    reconciliationStatus: z.enum(['not_run', 'complete', 'stale']),
    latestRunId: z.string().min(1).nullable(),
    evaluationDate: z.string().date().nullable(),
    inputDocumentIds: z.array(z.string().min(1)),
    documentedMedications: z.array(DocumentedMedicationSchema),
    checklistItems: z.array(ChecklistItemSchema),
    flags: z.array(ReconciliationFlagSchema),
  })
  .strict();

export const DemoActorSchema = z
  .object({
    id: z.string().min(1),
    displayName: z.string().min(1),
    mode: CareModeSchema,
    discipline: DisciplineSchema.nullable(),
  })
  .strict();

export const ResidentSchema = z
  .object({
    id: z.string().min(1),
    demoKey: z.string().min(1),
    displayName: z.string().min(1),
    description: z.string(),
    preferredLanguage: LanguageSchema,
    roomLabel: z.string().min(1),
    nextConferenceAt: z.string().datetime().nullable(),
    relationshipLabel: z.string().min(1),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    documentCount: z.number().int().nonnegative(),
    medicationCount: z.number().int().nonnegative(),
    openFlagCount: z.number().int().nonnegative(),
  })
  .strict();

export const CreateResidentRequestSchema = z
  .object({
    displayName: z.string().trim().min(1).max(200),
    description: z.string().trim().max(1_000).default(''),
    preferredLanguage: LanguageSchema.default('en'),
    roomLabel: z.string().trim().min(1).max(200),
    nextConferenceAt: z.string().datetime().nullable().default(null),
    relationshipLabel: z.string().trim().min(1).max(200).default('Person I support'),
  })
  .strict();

export const CaseFileEntrySchema = z
  .object({
    id: z.string().min(1),
    captureId: z.string().min(1),
    sourceType: z.enum(['capture', 'conference']).default('capture'),
    conferenceId: z.string().min(1).nullable().default(null),
    actionItemStatus: ActionItemStatusSchema.nullable().default(null),
    entryType: z.enum([
      'medication',
      'instruction',
      'lab_result',
      'observation',
      'conference_decision',
      'action_item',
    ]),
    category: z.string().min(1),
    originalWording: z.string().min(1),
    valueAsWritten: z.string().nullable(),
    unitAsWritten: z.string().nullable(),
    observedDateAsWritten: z.string().nullable(),
    discipline: DisciplineSchema.nullable(),
    authorId: z.string().min(1),
    authorDisplayName: z.string().min(1),
    confirmedAt: z.string().datetime(),
    confidence: ConfidenceSchema,
    sourcePage: z.number().int().nonnegative().nullable(),
    sourceBlockIds: z.array(z.string()),
    sourceStartSeconds: z.number().nonnegative().nullable(),
    sourceEndSeconds: z.number().positive().nullable(),
  })
  .strict();

export const ResidentCaseFileSchema = z
  .object({
    residentId: z.string().min(1),
    refreshedAt: z.string().datetime().nullable(),
    entries: z.array(CaseFileEntrySchema),
  })
  .strict();

export const BriefingCitationSchema = z
  .object({
    sourceType: z.enum(['capture', 'conference']).default('capture'),
    documentId: z.string().min(1).nullable(),
    claimId: z.string().min(1).nullable(),
    conferenceId: z.string().min(1).nullable().default(null),
    conferenceItemId: z.string().min(1).nullable().default(null),
  })
  .strict()
  .superRefine((citation, context) => {
    const captureIsValid =
      citation.sourceType === 'capture' &&
      citation.documentId !== null &&
      citation.conferenceId === null &&
      citation.conferenceItemId === null;
    const conferenceIsValid =
      citation.sourceType === 'conference' &&
      citation.documentId === null &&
      citation.claimId === null &&
      citation.conferenceId !== null &&
      citation.conferenceItemId !== null;
    if (!captureIsValid && !conferenceIsValid) {
      context.addIssue({
        code: 'custom',
        message: 'Briefing citation must identify one capture or conference item.',
      });
    }
  });

export const BriefingItemSchema = z
  .object({
    text: z.string().min(1),
    citations: z.array(BriefingCitationSchema).min(1),
  })
  .strict();

export const BriefingDisciplineSectionSchema = z
  .object({
    discipline: DisciplineSchema.nullable(),
    items: z.array(BriefingItemSchema),
  })
  .strict();

export const BriefingSourceSchema = z
  .object({
    documentId: z.string().min(1),
    filename: z.string().min(1),
    discipline: DisciplineSchema.nullable(),
    providerAsWritten: z.string().nullable(),
    documentDateAsWritten: z.string().nullable(),
    confirmedAt: z.string().datetime(),
  })
  .strict();

export const BriefingPackSnapshotSchema = z
  .object({
    resident: z.object({
      id: z.string().min(1),
      displayName: z.string().min(1),
      roomLabel: z.string().min(1),
      nextConferenceAt: z.string().datetime().nullable(),
    }),
    generatedAt: z.string().datetime(),
    summaryNotice: z.string().min(1),
    aiSummary: z
      .object({
        overview: z.string().min(1),
        positives: z.array(BriefingItemSchema),
        concerns: z.array(BriefingItemSchema),
        model: z.string().min(1),
        generatedAt: z.string().datetime(),
      })
      .strict(),
    inputDocumentIds: z.array(z.string().min(1)).min(1),
    reconciliationRunId: z.string().min(1).nullable(),
    changesSincePreviousConference: z.object({
      sinceLabel: z.string().min(1),
      items: z.array(BriefingItemSchema),
    }),
    disciplineSections: z.array(BriefingDisciplineSectionSchema),
    documentedMedicines: z.array(BriefingItemSchema),
    openSignals: z.array(ReconciliationFlagSchema),
    overdueAndUpcomingActions: z.array(BriefingItemSchema),
    previousConferenceDecisions: z.array(BriefingItemSchema).default([]),
    unfinishedConferenceActions: z.array(BriefingItemSchema).default([]),
    questionsForTeam: z.array(BriefingItemSchema),
    sources: z.array(BriefingSourceSchema).min(1),
  })
  .strict();

export const ClinicalAudienceSchema = z.enum([
  'resident',
  'family_caregiver',
  'clinical_staff',
]);

export const CreateClinicalConversationRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const AskClinicalAgentRequestSchema = z
  .object({
    question: z.string().trim().min(1).max(4_000),
  })
  .strict();

export const ClinicalCitationSchema = z
  .object({
    sourceId: z.string().min(1),
    recordType: z.string().min(1),
    title: z.string().min(1),
    documentId: z.string().min(1),
    claimId: z.string().min(1).nullable(),
    sourcePage: z.number().int().nonnegative().nullable(),
    recordedAt: z.string().min(1),
    excerpt: z.string().min(1),
  })
  .strict();

export const ClinicalAnswerSchema = z
  .object({
    summary: z.string().min(1),
    recordFindings: z.array(z.string().min(1)),
    generalInformation: z.array(z.string().min(1)),
    table: z
      .object({
        title: z.string().min(1),
        columns: z.array(z.string().min(1)).min(1).max(8),
        rows: z.array(z.array(z.string())).max(100),
      })
      .strict()
      .nullable(),
    chart: z
      .object({
        title: z.string().min(1),
        summary: z.string().min(1),
        points: z
          .array(
            z
              .object({
                label: z.string().min(1),
                value: z.number().finite(),
                unit: z.string().min(1).nullable(),
                series: z.string().min(1).nullable(),
              })
              .strict()
          )
          .min(1)
          .max(100),
      })
      .strict()
      .nullable(),
    citations: z.array(ClinicalCitationSchema),
    insufficientData: z.boolean(),
    urgent: z.boolean(),
    urgentMessage: z.string().min(1).nullable(),
    followUpPrompts: z.array(z.string().min(1)).max(4),
    audience: ClinicalAudienceSchema,
    model: z.string().min(1),
  })
  .strict();

export const ClinicalMessageSchema = z
  .object({
    id: z.string().min(1),
    conversationId: z.string().min(1),
    role: z.enum(['user', 'assistant']),
    question: z.string().min(1).nullable(),
    answer: ClinicalAnswerSchema.nullable(),
    createdAt: z.string().datetime(),
  })
  .strict()
  .superRefine((message, context) => {
    if (message.role === 'user' && (!message.question || message.answer)) {
      context.addIssue({ code: 'custom', message: 'A user message must contain only a question.' });
    }
    if (message.role === 'assistant' && (!message.answer || message.question)) {
      context.addIssue({ code: 'custom', message: 'An assistant message must contain only an answer.' });
    }
  });

export const ClinicalConversationSchema = z
  .object({
    id: z.string().min(1),
    residentId: z.string().min(1),
    actorId: z.string().min(1),
    title: z.string().min(1),
    audience: ClinicalAudienceSchema,
    messages: z.array(ClinicalMessageSchema),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export const BriefingPackSchema = z
  .object({
    id: z.string().min(1),
    residentId: z.string().min(1),
    createdByActorId: z.string().min(1),
    snapshot: BriefingPackSnapshotSchema,
    pdfUrl: z.string().min(1),
    createdAt: z.string().datetime(),
  })
  .strict();

export const ConferenceDecisionSchema = ConferenceDecisionProposalSchema.extend({
  conferenceId: z.string().min(1),
  residentId: z.string().min(1),
  confirmedByActorId: z.string().min(1),
  confirmedAt: z.string().datetime(),
}).strict();

export const ActionItemHistorySchema = z
  .object({
    id: z.string().min(1),
    actionItemId: z.string().min(1),
    actorId: z.string().min(1),
    actorDisplayName: z.string().min(1),
    fromStatus: ActionItemStatusSchema.nullable(),
    toStatus: ActionItemStatusSchema,
    createdAt: z.string().datetime(),
  })
  .strict();

export const ActionItemSchema = ConferenceActionProposalSchema.extend({
  conferenceId: z.string().min(1),
  residentId: z.string().min(1),
  status: ActionItemStatusSchema,
  confirmedByActorId: z.string().min(1),
  confirmedAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  history: z.array(ActionItemHistorySchema),
}).strict();

export const ConferenceSchema = z
  .object({
    id: z.string().min(1),
    residentId: z.string().min(1),
    briefingPackId: z.string().min(1).nullable(),
    startedByActorId: z.string().min(1),
    confirmedByActorId: z.string().min(1).nullable(),
    status: ConferenceStatusSchema,
    noteKind: ConferenceNoteKindSchema.nullable(),
    rawNotes: z.string(),
    correctedNotes: z.string().nullable(),
    originalFilename: z.string().min(1).nullable(),
    mimeType: z.string().min(1).nullable(),
    sourceFileUrl: z.string().min(1).nullable(),
    mediaDurationSeconds: z.number().positive().max(60).nullable(),
    transcriptSegments: z.array(TranscriptSegmentSchema),
    uncertainSpans: z.array(UncertainSpanSchema),
    proposedDecisions: z.array(ConferenceDecisionProposalSchema),
    proposedActionItems: z.array(ConferenceActionProposalSchema),
    decisions: z.array(ConferenceDecisionSchema),
    actionItems: z.array(ActionItemSchema),
    startedAt: z.string().datetime(),
    processedAt: z.string().datetime().nullable(),
    confirmedAt: z.string().datetime().nullable(),
    updatedAt: z.string().datetime(),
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
export type Discipline = z.infer<typeof DisciplineSchema>;
export type Language = z.infer<typeof LanguageSchema>;
export type CaptureKind = z.infer<typeof CaptureKindSchema>;
export type CaptureContext = z.infer<typeof CaptureContextSchema>;
export type DocumentType = z.infer<typeof DocumentTypeSchema>;
export type Confidence = z.infer<typeof ConfidenceSchema>;
export type Provenance = z.infer<typeof ProvenanceSchema>;
export type TranscriptSegment = z.infer<typeof TranscriptSegmentSchema>;
export type UncertainSpan = z.infer<typeof UncertainSpanSchema>;
export type MedicationClaim = z.infer<typeof MedicationClaimSchema>;
export type CareInstructionClaim = z.infer<typeof CareInstructionClaimSchema>;
export type LabResultClaim = z.infer<typeof LabResultClaimSchema>;
export type ObservationCategory = z.infer<typeof ObservationCategorySchema>;
export type ObservationClaim = z.infer<typeof ObservationClaimSchema>;
export type ConferenceStatus = z.infer<typeof ConferenceStatusSchema>;
export type ConferenceNoteKind = z.infer<typeof ConferenceNoteKindSchema>;
export type ActionItemStatus = z.infer<typeof ActionItemStatusSchema>;
export type ConferenceDecisionProposal = z.infer<
  typeof ConferenceDecisionProposalSchema
>;
export type ConferenceActionProposal = z.infer<
  typeof ConferenceActionProposalSchema
>;
export type ConferenceDecision = z.infer<typeof ConferenceDecisionSchema>;
export type ActionItemHistory = z.infer<typeof ActionItemHistorySchema>;
export type ActionItem = z.infer<typeof ActionItemSchema>;
export type Conference = z.infer<typeof ConferenceSchema>;
export type ClaimSet = z.infer<typeof ClaimSetSchema>;
export type DemoActor = z.infer<typeof DemoActorSchema>;
export type Resident = z.infer<typeof ResidentSchema>;
export type CreateResidentRequest = z.infer<typeof CreateResidentRequestSchema>;
export type CaseFileEntry = z.infer<typeof CaseFileEntrySchema>;
export type ResidentCaseFile = z.infer<typeof ResidentCaseFileSchema>;
export type BriefingCitation = z.infer<typeof BriefingCitationSchema>;
export type BriefingItem = z.infer<typeof BriefingItemSchema>;
export type BriefingPackSnapshot = z.infer<typeof BriefingPackSnapshotSchema>;
export type BriefingPack = z.infer<typeof BriefingPackSchema>;
export type ClinicalAudience = z.infer<typeof ClinicalAudienceSchema>;
export type ClinicalCitation = z.infer<typeof ClinicalCitationSchema>;
export type ClinicalAnswer = z.infer<typeof ClinicalAnswerSchema>;
export type ClinicalMessage = z.infer<typeof ClinicalMessageSchema>;
export type ClinicalConversation = z.infer<typeof ClinicalConversationSchema>;
export type DocumentMetadata = z.infer<typeof DocumentMetadataSchema>;
export type IngestDocumentFields = z.infer<typeof IngestDocumentFieldsSchema>;
export type DocumentDraft = z.infer<typeof DocumentDraftSchema>;
export type ConfirmDraftRequest = z.infer<typeof ConfirmDraftRequestSchema>;
export type ConfirmedDocument = z.infer<typeof ConfirmedDocumentSchema>;
export type TranslationNarratives = z.infer<typeof TranslationNarrativesSchema>;
export type TranslationContent = z.infer<typeof TranslationContentSchema>;
export type TranslationRecord = z.infer<typeof TranslationRecordSchema>;
export type InteractionRule = z.infer<typeof InteractionRuleSchema>;
export type ReconciliationEvidence = z.infer<typeof ReconciliationEvidenceSchema>;
export type ReconciliationFlag = z.infer<typeof ReconciliationFlagSchema>;
export type ReconciliationRun = z.infer<typeof ReconciliationRunSchema>;
export type DocumentedMedication = z.infer<typeof DocumentedMedicationSchema>;
export type ChecklistItem = z.infer<typeof ChecklistItemSchema>;
export type ResidentSummary = z.infer<typeof ResidentSummarySchema>;
