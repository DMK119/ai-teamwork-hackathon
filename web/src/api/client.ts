import axios from 'axios';

import type {
  ActorsResponse,
  ApiErrorResponse,
  BriefingPack,
  BriefingPackResponse,
  BriefingPacksResponse,
  ActionItem,
  ActionItemResponse,
  ActionItemStatus,
  CaptureContext,
  CaptureKind,
  CaseFileResponse,
  ClaimSet,
  Conference,
  ConferenceActionProposal,
  ConferenceDecisionProposal,
  ConferenceNoteKind,
  ConferenceResponse,
  ConferencesResponse,
  ConfirmedDocument,
  DemoActor,
  DocumentDraft,
  DocumentMetadata,
  DocumentResponse,
  DocumentsResponse,
  DraftResponse,
  Language,
  ObservationClaim,
  Resident,
  ResidentResponse,
  ResidentsResponse,
  TranslationRecord,
  TranslationResponse,
  ResidentCaseFile,
  ReconciliationFlagStatus,
  ReconciliationResponse,
  ReconciliationRun,
  ResidentSummary,
  ResidentSummaryResponse,
} from '../types';

const BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:4000';
const actorConfig = (actorId: string) => ({
  headers: { 'X-Demo-Actor-Id': actorId },
});

export const api = axios.create({
  baseURL: BASE_URL,
  timeout: 30_000,
});

export async function fetchDemoActors(): Promise<DemoActor[]> {
  const { data } = await api.get<ActorsResponse>('/api/demo-actors');
  return data.actors;
}

export async function fetchResidents(actorId: string): Promise<Resident[]> {
  const { data } = await api.get<ResidentsResponse>('/api/residents', actorConfig(actorId));
  return data.residents;
}

export async function fetchResident(residentId: string, actorId: string): Promise<Resident> {
  const { data } = await api.get<ResidentResponse>(
    `/api/residents/${residentId}`,
    actorConfig(actorId)
  );
  return data.resident;
}

export function sourceUrl(relativeUrl: string): string {
  return new URL(relativeUrl, `${BASE_URL}/`).toString();
}

export async function fetchDocuments(
  residentId: string,
  actorId: string
): Promise<ConfirmedDocument[]> {
  const { data } = await api.get<DocumentsResponse>(
    `/api/residents/${residentId}/documents`,
    actorConfig(actorId)
  );
  return data.documents;
}

export async function fetchCaseFile(
  residentId: string,
  actorId: string
): Promise<ResidentCaseFile> {
  const { data } = await api.get<CaseFileResponse>(
    `/api/residents/${residentId}/case-file`,
    actorConfig(actorId)
  );
  return data.caseFile;
}

export async function fetchResidentSummary(
  residentId: string,
  actorId: string
): Promise<ResidentSummary> {
  const { data } = await api.get<ResidentSummaryResponse>(
    `/api/residents/${residentId}/summary`,
    actorConfig(actorId)
  );
  return data.summary;
}

export async function runReconciliation(
  residentId: string,
  actorId: string
): Promise<ReconciliationRun> {
  const { data } = await api.post<ReconciliationResponse>(
    `/api/residents/${residentId}/reconcile`,
    {},
    actorConfig(actorId)
  );
  return data.reconciliation;
}

export async function updateReconciliationFlag(
  flagId: string,
  status: ReconciliationFlagStatus,
  actorId: string
): Promise<void> {
  await api.patch(
    `/api/reconciliation-flags/${flagId}`,
    { status },
    actorConfig(actorId)
  );
}

export async function fetchBriefingPacks(
  residentId: string,
  actorId: string
): Promise<BriefingPack[]> {
  const { data } = await api.get<BriefingPacksResponse>(
    `/api/residents/${residentId}/briefing-packs`,
    actorConfig(actorId)
  );
  return data.briefingPacks;
}

export async function generateBriefingPack(
  residentId: string,
  actorId: string
): Promise<BriefingPack> {
  const { data } = await api.post<BriefingPackResponse>(
    `/api/residents/${residentId}/briefing-packs`,
    {},
    actorConfig(actorId)
  );
  return data.briefingPack;
}

export async function fetchBriefingPack(
  packId: string,
  actorId: string
): Promise<BriefingPack> {
  const { data } = await api.get<BriefingPackResponse>(
    `/api/briefing-packs/${packId}`,
    actorConfig(actorId)
  );
  return data.briefingPack;
}

export async function fetchConferences(
  residentId: string,
  actorId: string
): Promise<Conference[]> {
  const { data } = await api.get<ConferencesResponse>(
    `/api/residents/${residentId}/conferences`,
    actorConfig(actorId)
  );
  return data.conferences;
}

export async function startConference(
  residentId: string,
  actorId: string,
  briefingPackId: string | null = null
): Promise<Conference> {
  const { data } = await api.post<ConferenceResponse>(
    `/api/residents/${residentId}/conferences`,
    { briefingPackId },
    actorConfig(actorId)
  );
  return data.conference;
}

export async function fetchConference(
  conferenceId: string,
  actorId: string
): Promise<Conference> {
  const { data } = await api.get<ConferenceResponse>(
    `/api/conferences/${conferenceId}`,
    actorConfig(actorId)
  );
  return data.conference;
}

export async function processConferenceNotes({
  conferenceId,
  actorId,
  noteKind,
  typedNotes,
  mediaDurationSeconds,
  file,
}: {
  conferenceId: string;
  actorId: string;
  noteKind: ConferenceNoteKind;
  typedNotes: string | null;
  mediaDurationSeconds: number | null;
  file: File | null;
}): Promise<Conference> {
  const form = new FormData();
  form.append('noteKind', noteKind);
  if (typedNotes) form.append('typedNotes', typedNotes);
  if (mediaDurationSeconds !== null) {
    form.append('mediaDurationSeconds', String(mediaDurationSeconds));
  }
  if (file) form.append('file', file, file.name);
  const { data } = await api.post<ConferenceResponse>(
    `/api/conferences/${conferenceId}/process-notes`,
    form,
    actorConfig(actorId)
  );
  return data.conference;
}

export async function confirmConferenceOutcomes({
  conferenceId,
  actorId,
  correctedNotes,
  decisions,
  actionItems,
  resolvedUncertainties,
}: {
  conferenceId: string;
  actorId: string;
  correctedNotes: string;
  decisions: ConferenceDecisionProposal[];
  actionItems: ConferenceActionProposal[];
  resolvedUncertainties: Array<{
    fieldPath: string;
    correctedValue: string;
  }>;
}): Promise<Conference> {
  const { data } = await api.post<ConferenceResponse>(
    `/api/conferences/${conferenceId}/confirm-outcomes`,
    { correctedNotes, decisions, actionItems, resolvedUncertainties },
    actorConfig(actorId)
  );
  return data.conference;
}

export async function updateActionItemStatus(
  actionItemId: string,
  actorId: string,
  status: ActionItemStatus
): Promise<ActionItem> {
  const { data } = await api.patch<ActionItemResponse>(
    `/api/action-items/${actionItemId}`,
    { status },
    actorConfig(actorId)
  );
  return data.actionItem;
}

export async function openBriefingPackPdf(
  pdfUrl: string,
  actorId: string
): Promise<void> {
  const response = await api.get<Blob>(pdfUrl, {
    ...actorConfig(actorId),
    responseType: 'blob',
  });
  const objectUrl = URL.createObjectURL(response.data);
  window.open(objectUrl, '_blank', 'noopener,noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

export async function fetchDocument(
  documentId: string,
  actorId: string
): Promise<ConfirmedDocument> {
  const { data } = await api.get<DocumentResponse>(
    `/api/captures/${documentId}`,
    actorConfig(actorId)
  );
  return data.document;
}

export async function translateDocument(
  documentId: string,
  language: Language,
  actorId: string
): Promise<TranslationRecord> {
  const { data } = await api.post<TranslationResponse>(
    `/api/captures/${documentId}/translate`,
    { language },
    actorConfig(actorId)
  );
  return data.translation;
}

export async function ingestDocument({
  residentId,
  actorId,
  captureKind,
  captureContext,
  mediaDurationSeconds,
  typedText,
  metadata,
  file,
}: {
  residentId: string;
  actorId: string;
  captureKind: CaptureKind;
  captureContext: CaptureContext;
  mediaDurationSeconds: number | null;
  typedText: string | null;
  metadata: DocumentMetadata;
  file: File | null;
}): Promise<DocumentDraft> {
  const form = new FormData();
  form.append('residentId', residentId);
  form.append('captureKind', captureKind);
  form.append('captureContext', captureContext);
  if (mediaDurationSeconds !== null) {
    form.append('mediaDurationSeconds', String(mediaDurationSeconds));
  }
  if (typedText !== null) form.append('typedText', typedText);
  form.append('documentType', metadata.documentType);
  form.append('providerAsWritten', metadata.providerAsWritten ?? '');
  form.append('specialtyAsWritten', metadata.specialtyAsWritten ?? '');
  form.append('documentDateAsWritten', metadata.documentDateAsWritten ?? '');
  if (file) form.append('file', file, file.name);
  const { data } = await api.post<DraftResponse>(
    '/api/captures/ingest',
    form,
    actorConfig(actorId)
  );
  return data.draft;
}

export async function fetchDraft(draftId: string, actorId: string): Promise<DocumentDraft> {
  const { data } = await api.get<DraftResponse>(
    `/api/captures/drafts/${draftId}`,
    actorConfig(actorId)
  );
  return data.draft;
}

export async function deleteDraft(draftId: string, actorId: string): Promise<void> {
  await api.delete(`/api/captures/drafts/${draftId}`, actorConfig(actorId));
}

export async function confirmDraft({
  draftId,
  actorId,
  correctedRawText,
  metadata,
  claims,
  observations,
  resolvedUncertainties,
}: {
  draftId: string;
  actorId: string;
  correctedRawText: string;
  metadata: DocumentMetadata;
  claims: ClaimSet;
  observations: ObservationClaim[];
  resolvedUncertainties: Array<{ fieldPath: string; correctedValue: string }>;
}): Promise<ConfirmedDocument> {
  const { data } = await api.post<DocumentResponse>(
    `/api/captures/drafts/${draftId}/confirm`,
    { correctedRawText, metadata, claims, observations, resolvedUncertainties },
    actorConfig(actorId)
  );
  return data.document;
}

export function apiErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError<ApiErrorResponse>(error)) {
    return error.response?.data?.error?.message ?? fallback;
  }
  return fallback;
}
