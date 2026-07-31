const express = require('express');
const { v4: uuid } = require('uuid');
const db = require('../db');

const router = express.Router();

// POST /api/notes/confirm - specialist has reviewed/edited the draft; persist it.
// Nothing reaches the resident's permanent record until this is called.
router.post('/confirm', express.json(), (req, res) => {
  const {
    residentId,
    specialistId,
    discipline,
    mediaType,
    sourceFileUrl,
    extractedText,
    summary,
    key_observations,
    flags,
    confidence,
    familyVisible,
  } = req.body;

  if (!residentId || !discipline) {
    return res.status(400).json({ error: 'residentId and discipline are required' });
  }

  const id = uuid();
  db.prepare(`
    INSERT INTO notes
      (id, resident_id, specialist_id, discipline, media_type, source_file_url,
       extracted_text, summary, key_observations, flags, confidence, family_visible, created_at)
    VALUES (@id, @residentId, @specialistId, @discipline, @mediaType, @sourceFileUrl,
            @extractedText, @summary, @keyObservations, @flags, @confidence, @familyVisible, @createdAt)
  `).run({
    id,
    residentId,
    specialistId: specialistId || null,
    discipline,
    mediaType: mediaType || 'unknown',
    sourceFileUrl: sourceFileUrl || null,
    extractedText: extractedText || '',
    summary: summary || '',
    keyObservations: JSON.stringify(key_observations || []),
    flags: JSON.stringify(flags || []),
    confidence: confidence || 'medium',
    familyVisible: familyVisible === false ? 0 : 1,
    createdAt: new Date().toISOString(),
  });

  db.prepare(
    'INSERT INTO activity_log (id, resident_id, actor_role, action, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(uuid(), residentId, 'specialist', `Confirmed a new ${discipline} note`, new Date().toISOString());

  res.status(201).json({ noteId: id });
});

module.exports = router;
