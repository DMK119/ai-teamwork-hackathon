import { Router } from 'express';
import db from '../db';
import * as mistral from '../lib/mistral';
import type { ResidentNote } from '../lib/mistral';

const router = Router();

interface NoteRow {
  id: string;
  discipline: string;
  summary: string;
  key_observations: string | null;
  flags: string | null;
  source_file_url: string | null;
  created_at: string;
}

function loadNotes(
  residentId: string,
  { familyOnly }: { familyOnly?: boolean } = {}
): ResidentNote[] {
  const sql = familyOnly
    ? 'SELECT * FROM notes WHERE resident_id = ? AND family_visible = 1 ORDER BY created_at DESC'
    : 'SELECT * FROM notes WHERE resident_id = ? ORDER BY created_at DESC';
  return (db.prepare(sql).all(residentId) as unknown as NoteRow[]).map((n) => ({
    id: n.id,
    discipline: n.discipline,
    summary: n.summary,
    key_observations: JSON.parse(n.key_observations || '[]'),
    flags: JSON.parse(n.flags || '[]'),
    sourceFileUrl: n.source_file_url,
    createdAt: n.created_at,
  }));
}

// GET /api/report/nurse/:residentId - full cross-disciplinary briefing
router.get('/nurse/:residentId', async (req, res) => {
  const notes = loadNotes(req.params.residentId);
  const summary = await mistral.nurseSummary(notes);
  res.json({ summary, notes });
});

// GET /api/report/family/:residentId - plain-language, family-visible only
router.get('/family/:residentId', async (req, res) => {
  const notes = loadNotes(req.params.residentId, { familyOnly: true });
  const summary = await mistral.familySummary(notes);
  res.json({ summary, notes });
});

export default router;
