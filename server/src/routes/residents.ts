import { Router } from 'express';
import db from '../db';

const router = Router();

interface NoteRow {
  key_observations: string | null;
  flags: string | null;
  family_visible: number;
  [key: string]: unknown;
}

router.get('/', (req, res) => {
  const residents = db.prepare('SELECT * FROM residents').all();
  res.json(residents);
});

router.get('/:id', (req, res) => {
  const resident = db.prepare('SELECT * FROM residents WHERE id = ?').get(req.params.id);
  if (!resident) return res.status(404).json({ error: 'Resident not found' });
  res.json(resident);
});

router.get('/:id/notes', (req, res) => {
  const { familyVisibleOnly } = req.query;
  let notes;
  if (familyVisibleOnly === 'true') {
    notes = db
      .prepare('SELECT * FROM notes WHERE resident_id = ? AND family_visible = 1 ORDER BY created_at DESC')
      .all(req.params.id);
  } else {
    notes = db.prepare('SELECT * FROM notes WHERE resident_id = ? ORDER BY created_at DESC').all(req.params.id);
  }
  const parsed = (notes as unknown as NoteRow[]).map((n) => ({
    ...n,
    key_observations: JSON.parse(n.key_observations || '[]'),
    flags: JSON.parse(n.flags || '[]'),
    familyVisible: Boolean(n.family_visible),
  }));
  res.json(parsed);
});

router.get('/:id/activity', (req, res) => {
  const rows = db
    .prepare('SELECT * FROM activity_log WHERE resident_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(req.params.id);
  res.json(rows);
});

export default router;
