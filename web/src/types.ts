export type Role = 'specialist' | 'nurse' | 'family';

export type Discipline =
  | 'nursing'
  | 'medical'
  | 'physio'
  | 'dietetics'
  | 'other';

export interface User {
  id: string;
  name: string;
  role: Role;
  discipline?: Discipline;
}

export interface Resident {
  id: string;
  name: string;
  room: string;
  facility_id: string;
}

export interface StructuredDraft {
  summary: string;
  key_observations: string[];
  flags: string[];
  discipline?: string;
}

export interface UploadDraft {
  extractedText: string;
  structuredDraft: StructuredDraft;
  confidence: 'high' | 'medium' | 'low';
  sourceFileUrl: string;
  mediaType: string;
  discipline: Discipline;
  residentId: string;
  specialistId?: string;
}

export interface ConfirmNoteInput {
  residentId: string;
  specialistId: string;
  discipline: Discipline;
  mediaType: string;
  sourceFileUrl: string;
  extractedText: string;
  summary: string;
  key_observations: string[];
  flags: string[];
  confidence: UploadDraft['confidence'];
  familyVisible: boolean;
}

export interface Note {
  id: string;
  discipline: Discipline;
  summary: string;
  key_observations: string[];
  flags: string[];
  sourceFileUrl: string | null;
  createdAt: string;
}

export interface Report {
  summary: string;
  notes: Note[];
}

export interface ActivityEntry {
  id: string;
  resident_id: string;
  actor_role: string;
  action: string;
  created_at: string;
}
