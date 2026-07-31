// Used only if the backend is unreachable (e.g. rehearsing the demo screens
// with no wifi). Normal operation goes through src/api/client.ts.

import type { Discipline, Resident, Role, User } from '../types';

export const MOCK_USERS: Record<Role, User> = {
  specialist: { id: 'user-specialist-1', name: 'Priya (RN)', role: 'specialist', discipline: 'nursing' },
  nurse: { id: 'user-nurse-1', name: 'Sam (Coordinator)', role: 'nurse' },
  family: { id: 'user-family-1', name: 'Ellis Family', role: 'family' },
};

export const MOCK_RESIDENTS: Resident[] = [
  { id: 'res-001', name: 'Margaret Ellis', room: 'Room 12B', facility_id: 'facility-demo' },
  { id: 'res-002', name: 'Harold Ng', room: 'Room 4A', facility_id: 'facility-demo' },
];

export const DISCIPLINES: Discipline[] = ['nursing', 'medical', 'physio', 'dietetics', 'other'];
