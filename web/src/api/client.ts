import axios from 'axios';

import type { CareCase, CaseResponse, CasesResponse } from '../types';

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
