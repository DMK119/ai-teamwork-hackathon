import db from './db';

interface DemoNote {
  [key: string]: string | number | null;
  id: string;
  residentId: string;
  specialistId: string;
  discipline: string;
  mediaType: string;
  sourceFileUrl: string | null;
  extractedText: string;
  summary: string;
  keyObservations: string;
  flags: string;
  confidence: string;
  familyVisible: number;
  createdAt: string;
}

function seed(): void {
  const residentCount = (
    db.prepare('SELECT COUNT(*) AS c FROM residents').get() as { c: number }
  ).c;
  if (residentCount > 0) return;

  const insertResident = db.prepare(
    'INSERT INTO residents (id, name, room, facility_id) VALUES (?, ?, ?, ?)'
  );
  insertResident.run('res-001', 'Margaret Ellis', 'Room 12B', 'facility-demo');
  insertResident.run('res-002', 'Harold Ng', 'Room 4A', 'facility-demo');

  const insertUser = db.prepare(
    'INSERT INTO users (id, name, role, discipline) VALUES (?, ?, ?, ?)'
  );
  insertUser.run('user-specialist-1', 'Priya (RN)', 'specialist', 'nursing');
  insertUser.run('user-specialist-2', 'Dr. Chen', 'specialist', 'medical');
  insertUser.run('user-nurse-1', 'Sam (Coordinator)', 'nurse', null);
  insertUser.run('user-family-1', 'Ellis Family', 'family', null);

  const insertNote = db.prepare(`
    INSERT INTO notes
      (id, resident_id, specialist_id, discipline, media_type, source_file_url,
       extracted_text, summary, key_observations, flags, confidence, family_visible, created_at)
    VALUES (@id, @residentId, @specialistId, @discipline, @mediaType, @sourceFileUrl,
            @extractedText, @summary, @keyObservations, @flags, @confidence, @familyVisible, @createdAt)
  `);

  const demoNotes: DemoNote[] = [
    {
      id: 'note-demo-1',
      residentId: 'res-001',
      specialistId: 'user-specialist-1',
      discipline: 'nursing',
      mediaType: 'photo',
      sourceFileUrl: null,
      extractedText: 'Margaret reports increased fatigue this week. Mobility unchanged, still using walking frame independently. Appetite slightly reduced at dinner.',
      summary: 'Increased fatigue noted this week; mobility and appetite mostly stable with a slight dinner appetite drop.',
      keyObservations: JSON.stringify([
        'Increased fatigue reported this week',
        'Mobility unchanged - independent with walking frame',
        'Appetite slightly reduced at dinner',
      ]),
      flags: JSON.stringify([]),
      confidence: 'high',
      familyVisible: 1,
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 2).toISOString(),
    },
    {
      id: 'note-demo-2',
      residentId: 'res-001',
      specialistId: 'user-specialist-2',
      discipline: 'medical',
      mediaType: 'pdf',
      sourceFileUrl: null,
      extractedText: 'Review for Margaret Ellis: blood pressure trending slightly low over last 3 readings (last reading 98/62). Recommend continued monitoring, consider medication review if trend continues.',
      summary: 'Blood pressure trending low over the last three readings; monitoring recommended, possible medication review.',
      keyObservations: JSON.stringify([
        'Blood pressure trending low (last reading 98/62)',
        'Three consecutive low readings',
      ]),
      flags: JSON.stringify(['Possible medication review needed if low BP trend continues']),
      confidence: 'high',
      familyVisible: 0,
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24).toISOString(),
    },
  ];

  for (const n of demoNotes) insertNote.run(n);
}

seed();

export default seed;
