export type CareMode = 'self' | 'caregiver';
export type Language = 'en' | 'zh-CN';
export type DocumentType =
  | 'after_visit_summary'
  | 'discharge_summary'
  | 'prescription_label'
  | 'pill_bottle_label'
  | 'laboratory_result'
  | 'referral_follow_up'
  | 'other';
export type Confidence = 'high' | 'medium' | 'low' | 'uncertain';

export interface CareSession {
  mode: CareMode;
  preferredLanguage: Language;
}

export interface CareCase {
  id: string;
  demoKey: string;
  displayName: string;
  description: string;
  preferredLanguage: Language;
  createdAt: string;
  updatedAt: string;
  documentCount: number;
  medicationCount: number;
  openFlagCount: number;
}

export interface CasesResponse {
  cases: CareCase[];
}

export interface CaseResponse {
  case: CareCase;
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    retryable: boolean;
  };
}

export interface DocumentMetadata {
  documentType: DocumentType;
  providerAsWritten: string | null;
  specialtyAsWritten: string | null;
  documentDateAsWritten: string | null;
}

export interface Provenance {
  page: number | null;
  blockId: string | null;
  text: string;
  confidence: number | null;
  boundingBox: {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null;
}

export interface UncertainSpan {
  fieldPath: string;
  textAsRead: string;
  reason: string;
  sourcePage: number | null;
  sourceBlockIds: string[];
  resolved: boolean;
}

interface SourceClaim {
  id: string;
  confidence: Confidence;
  sourcePage: number | null;
  sourceBlockIds: string[];
}

export interface MedicationClaim extends SourceClaim {
  nameAsWritten: string;
  normalizedName: string | null;
  doseAsWritten: string | null;
  routeAsWritten: string | null;
  frequencyAsWritten: string | null;
  timingAsWritten: string | null;
  foodInstructionAsWritten: string | null;
  status: 'start' | 'continue' | 'stop' | 'unclear';
  indicationAsWritten: string | null;
  prescriberAsWritten: string | null;
}

export interface CareInstructionClaim extends SourceClaim {
  instructionAsWritten: string;
  category: 'medication' | 'monitoring' | 'appointment' | 'test' | 'referral' | 'other';
  state: 'planned' | 'completed' | 'cancelled' | 'unclear';
  dueDateAsWritten: string | null;
  dueDateIso: string | null;
  responsiblePartyAsWritten: string | null;
}

export interface LabResultClaim extends SourceClaim {
  testNameAsWritten: string;
  valueAsWritten: string;
  unitAsWritten: string | null;
  referenceRangeAsWritten: string | null;
  collectionDateAsWritten: string | null;
}

export interface ClaimSet {
  medications: MedicationClaim[];
  instructions: CareInstructionClaim[];
  labResults: LabResultClaim[];
}

export interface DocumentDraft extends DocumentMetadata {
  id: string;
  caseId: string;
  processingStatus: 'processing' | 'ready' | 'error';
  originalFilename: string;
  mimeType: string;
  sourceFileUrl: string;
  rawText: string;
  extractionConfidence: Confidence;
  uncertainSpans: UncertainSpan[];
  provenance: Provenance[];
  proposedClaims: ClaimSet;
  processingError: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConfirmedDocument extends DocumentMetadata {
  id: string;
  caseId: string;
  originalFilename: string;
  mimeType: string;
  sourceFileUrl: string;
  rawText: string;
  extractionConfidence: Confidence;
  provenance: Provenance[];
  revision: number;
  confirmedAt: string;
  createdAt: string;
  updatedAt: string;
  claims: ClaimSet;
}

export interface DraftResponse {
  draft: DocumentDraft;
}

export interface DocumentsResponse {
  documents: ConfirmedDocument[];
}

export interface DocumentResponse {
  document: ConfirmedDocument;
}

interface TranslationSource {
  claimId: string;
  originalWording: string;
  explanation: string;
  sourcePage: number | null;
  sourceBlockIds: string[];
}

export interface MedicationTranslation extends TranslationSource {
  nameAsWritten: string;
  doseAsWritten: string | null;
  routeAsWritten: string | null;
  frequencyAsWritten: string | null;
  timingAsWritten: string | null;
  foodInstructionAsWritten: string | null;
}

export interface InstructionTranslation extends TranslationSource {
  dueDateAsWritten: string | null;
  dueDateIso: string | null;
}

export interface LabResultTranslation extends TranslationSource {
  testNameAsWritten: string;
  valueAsWritten: string;
  unitAsWritten: string | null;
  referenceRangeAsWritten: string | null;
  collectionDateAsWritten: string | null;
}

export interface TranslationContent {
  documentId: string;
  language: Language;
  documentRevision: number;
  medications: MedicationTranslation[];
  instructions: InstructionTranslation[];
  labResults: LabResultTranslation[];
}

export interface TranslationRecord {
  id: string;
  documentId: string;
  language: Language;
  documentRevision: number;
  content: TranslationContent;
  model: string;
  readabilityGrade: number | null;
  createdAt: string;
  cached: boolean;
}

export interface TranslationResponse {
  translation: TranslationRecord;
}
