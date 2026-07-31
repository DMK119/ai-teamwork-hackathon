import axios from 'axios';
import { Platform } from 'react-native';
import type {
  ActivityEntry,
  ConfirmNoteInput,
  Discipline,
  Note,
  Report,
  Resident,
  UploadDraft,
} from '../types';

// If you're opening this from a different device than the one running the
// server (e.g. a phone's browser), "localhost" would point at that device
// itself, not the server. Set EXPO_PUBLIC_API_BASE_URL to the server
// machine's LAN IP (e.g. http://192.168.1.23:4000) in web/.env for that case.
const BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:4000';

export const api = axios.create({
  baseURL: BASE_URL,
  timeout: 30000,
});

export async function fetchResidents(): Promise<Resident[]> {
  const { data } = await api.get('/api/residents');
  return data;
}

export async function fetchResidentNotes(
  residentId: string,
  { familyVisibleOnly }: { familyVisibleOnly?: boolean } = {}
): Promise<Note[]> {
  const { data } = await api.get(`/api/residents/${residentId}/notes`, {
    params: familyVisibleOnly ? { familyVisibleOnly: 'true' } : {},
  });
  return data;
}

export async function fetchActivityLog(residentId: string): Promise<ActivityEntry[]> {
  const { data } = await api.get(`/api/residents/${residentId}/activity`);
  return data;
}

export async function uploadObservation({
  fileUri,
  fileName,
  mimeType,
  residentId,
  specialistId,
  discipline,
  mediaType,
}: {
  fileUri: string;
  fileName: string;
  mimeType: string;
  residentId: string;
  specialistId: string;
  discipline: Discipline;
  mediaType: string;
}): Promise<UploadDraft> {
  const form = new FormData();

  if (Platform.OS === 'web') {
    // On web the picker gives us a blob: URL, not a real filesystem path -
    // fetch it back into an actual Blob so FormData can attach real file
    // content (the RN-style {uri, name, type} shorthand below only works
    // inside the native app, not a browser).
    const blob = await (await fetch(fileUri)).blob();
    form.append('file', blob, fileName);
  } else {
    form.append('file', { uri: fileUri, name: fileName, type: mimeType } as any);
  }

  form.append('residentId', residentId);
  form.append('specialistId', specialistId);
  form.append('discipline', discipline);
  form.append('mediaType', mediaType);

  // Don't set Content-Type manually on web - the browser must generate its
  // own multipart boundary, which a hardcoded header would clobber, causing
  // the server to silently fail to parse the upload.
  const config = Platform.OS === 'web' ? {} : { headers: { 'Content-Type': 'multipart/form-data' } };
  const { data } = await api.post('/api/upload', form, config);
  return data;
}

export async function confirmNote(draft: ConfirmNoteInput): Promise<{ noteId: string }> {
  const { data } = await api.post('/api/notes/confirm', draft);
  return data;
}

export async function fetchNurseReport(residentId: string): Promise<Report> {
  const { data } = await api.get(`/api/report/nurse/${residentId}`);
  return data;
}

export async function fetchFamilyReport(residentId: string): Promise<Report> {
  const { data } = await api.get(`/api/report/family/${residentId}`);
  return data;
}

export async function askNurseAgent(residentId: string, message: string): Promise<string> {
  const { data } = await api.post('/api/agent/nurse', { residentId, message });
  return data.reply;
}

export async function askFamilyAgent(residentId: string, message: string): Promise<string> {
  const { data } = await api.post('/api/agent/family', { residentId, message });
  return data.reply;
}
