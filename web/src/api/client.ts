import axios from 'axios';

import type {
  ApiErrorResponse,
  CareCase,
  CareMode,
  CaseResponse,
  CasesResponse,
  ClaimSet,
  ConfirmedDocument,
  DocumentDraft,
  DocumentMetadata,
  DocumentResponse,
  DocumentsResponse,
  DraftResponse,
  Language,
  TranslationRecord,
  TranslationResponse,
} from '../types';

const BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:4000';

export const api = axios.create({
  baseURL: BASE_URL,
  timeout: 30_000,
});

export async function fetchCases(): Promise<CareCase[]> {
  const { data } = await api.get<CasesResponse>('/api/cases');
  return data.cases;
}

export async function fetchCase(caseId: string): Promise<CareCase> {
  const { data } = await api.get<CaseResponse>(`/api/cases/${caseId}`);
  return data.case;
}

export function sourceUrl(relativeUrl: string): string {
  return new URL(relativeUrl, `${BASE_URL}/`).toString();
}

export async function fetchDocuments(caseId: string): Promise<ConfirmedDocument[]> {
  const { data } = await api.get<DocumentsResponse>(`/api/cases/${caseId}/documents`);
  return data.documents;
}

export async function fetchDocument(documentId: string): Promise<ConfirmedDocument> {
  const { data } = await api.get<DocumentResponse>(`/api/documents/${documentId}`);
  return data.document;
}

export async function translateDocument(
  documentId: string,
  language: Language
): Promise<TranslationRecord> {
  const { data } = await api.post<TranslationResponse>(
    `/api/documents/${documentId}/translate`,
    { language }
  );
  return data.translation;
}

export async function ingestDocument({
  caseId,
  actorType,
  metadata,
  file,
}: {
  caseId: string;
  actorType: CareMode;
  metadata: DocumentMetadata;
  file: File;
}): Promise<DocumentDraft> {
  const form = new FormData();
  form.append('caseId', caseId);
  form.append('actorType', actorType);
  form.append('documentType', metadata.documentType);
  form.append('providerAsWritten', metadata.providerAsWritten ?? '');
  form.append('specialtyAsWritten', metadata.specialtyAsWritten ?? '');
  form.append('documentDateAsWritten', metadata.documentDateAsWritten ?? '');
  form.append('file', file, file.name);
  const { data } = await api.post<DraftResponse>('/api/documents/ingest', form);
  return data.draft;
}

export async function fetchDraft(draftId: string): Promise<DocumentDraft> {
  const { data } = await api.get<DraftResponse>(`/api/documents/drafts/${draftId}`);
  return data.draft;
}

export async function deleteDraft(draftId: string): Promise<void> {
  await api.delete(`/api/documents/drafts/${draftId}`);
}

export async function confirmDraft({
  draftId,
  actorType,
  metadata,
  claims,
  resolvedUncertainties,
}: {
  draftId: string;
  actorType: CareMode;
  metadata: DocumentMetadata;
  claims: ClaimSet;
  resolvedUncertainties: Array<{ fieldPath: string; correctedValue: string }>;
}): Promise<ConfirmedDocument> {
  const { data } = await api.post<DocumentResponse>(`/api/documents/drafts/${draftId}/confirm`, {
    actorType,
    metadata,
    claims,
    resolvedUncertainties,
  });
  return data.document;
}

export function apiErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError<ApiErrorResponse>(error)) {
    return error.response?.data?.error?.message ?? fallback;
  }
  return fallback;
}
