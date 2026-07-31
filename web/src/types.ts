export type CareMode = 'self' | 'caregiver';
export type Language = 'en' | 'zh-CN';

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
