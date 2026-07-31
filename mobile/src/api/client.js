import axios from 'axios';

// When running in Expo Go on a physical phone, "localhost" points at the
// phone itself, not your laptop. Set EXPO_PUBLIC_API_BASE_URL to your
// machine's LAN IP (e.g. http://192.168.1.23:4000) in mobile/.env for that
// case. iOS Simulator / Android Emulator can keep the localhost default.
const BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:4000';

export const api = axios.create({
  baseURL: BASE_URL,
  timeout: 30000,
});

export async function fetchResidents() {
  const { data } = await api.get('/api/residents');
  return data;
}

export async function fetchResidentNotes(residentId, { familyVisibleOnly } = {}) {
  const { data } = await api.get(`/api/residents/${residentId}/notes`, {
    params: familyVisibleOnly ? { familyVisibleOnly: 'true' } : {},
  });
  return data;
}

export async function fetchActivityLog(residentId) {
  const { data } = await api.get(`/api/residents/${residentId}/activity`);
  return data;
}

export async function uploadObservation({ fileUri, fileName, mimeType, residentId, specialistId, discipline, mediaType }) {
  const form = new FormData();
  form.append('file', { uri: fileUri, name: fileName, type: mimeType });
  form.append('residentId', residentId);
  form.append('specialistId', specialistId);
  form.append('discipline', discipline);
  form.append('mediaType', mediaType);

  const { data } = await api.post('/api/upload', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function confirmNote(draft) {
  const { data } = await api.post('/api/notes/confirm', draft);
  return data;
}

export async function fetchNurseReport(residentId) {
  const { data } = await api.get(`/api/report/nurse/${residentId}`);
  return data;
}

export async function fetchFamilyReport(residentId) {
  const { data } = await api.get(`/api/report/family/${residentId}`);
  return data;
}

export async function askNurseAgent(residentId, message) {
  const { data } = await api.post('/api/agent/nurse', { residentId, message });
  return data.reply;
}

export async function askFamilyAgent(residentId, message) {
  const { data } = await api.post('/api/agent/family', { residentId, message });
  return data.reply;
}
