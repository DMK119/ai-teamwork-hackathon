const express = require('express');
const { v4: uuid } = require('uuid');
const db = require('../db');
const mistral = require('../lib/mistral');

const router = express.Router();

const NURSE_PERSONA =
  "You are a clinical assistant supporting a nurse coordinator's case conference preparation for one resident. You have access to a search_resident_notes tool that retrieves this resident's structured notes, tagged by discipline and date. Answer only using information returned by that tool, and always cite which note(s) your answer is drawn from. If asked something the notes don't cover, say so plainly rather than guessing. You may point out discrepancies between disciplines. You must never issue a new clinical instruction or medication change — you organize and summarize existing documented information only.";

const FAMILY_PERSONA =
  "You are a warm, plain-language assistant helping a resident's family understand their care updates. You have access to a search_resident_notes tool, restricted to notes marked family-visible. Never give medical advice, a diagnosis, or a prognosis. If asked a clinical question outside what's documented, say the care team is the right person to ask and offer to help them get in touch. Keep language simple and reassuring without minimizing genuine concerns.";

function makeToolImpl(residentId, familyVisibleOnly) {
  return ({ discipline }) => {
    let sql = 'SELECT * FROM notes WHERE resident_id = ?';
    const params = [residentId];
    if (familyVisibleOnly) sql += ' AND family_visible = 1';
    if (discipline) {
      sql += ' AND discipline = ?';
      params.push(discipline);
    }
    sql += ' ORDER BY created_at DESC LIMIT 20';
    return db.prepare(sql).all(...params).map((n) => ({
      id: n.id,
      discipline: n.discipline,
      summary: n.summary,
      key_observations: JSON.parse(n.key_observations || '[]'),
      flags: JSON.parse(n.flags || '[]'),
      createdAt: n.created_at,
    }));
  };
}

function loadHistory(residentId, agentType) {
  const row = db
    .prepare('SELECT * FROM conversation_logs WHERE resident_id = ? AND agent_type = ? ORDER BY created_at DESC LIMIT 1')
    .get(residentId, agentType);
  return row ? JSON.parse(row.messages) : [];
}

function saveHistory(residentId, agentType, messages) {
  db.prepare(
    'INSERT INTO conversation_logs (id, resident_id, agent_type, messages, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(uuid(), residentId, agentType, JSON.stringify(messages), new Date().toISOString());
}

router.post('/nurse', express.json(), async (req, res) => {
  const { residentId, message } = req.body;
  if (!residentId || !message) return res.status(400).json({ error: 'residentId and message are required' });

  const history = loadHistory(residentId, 'nurse');
  const reply = await mistral.agentChat({
    persona: NURSE_PERSONA,
    message,
    history,
    toolImpl: makeToolImpl(residentId, false),
  });

  const updated = [...history, { role: 'user', content: message }, { role: 'assistant', content: reply }];
  saveHistory(residentId, 'nurse', updated);
  res.json({ reply });
});

router.post('/family', express.json(), async (req, res) => {
  const { residentId, message } = req.body;
  if (!residentId || !message) return res.status(400).json({ error: 'residentId and message are required' });

  const history = loadHistory(residentId, 'family');
  const reply = await mistral.agentChat({
    persona: FAMILY_PERSONA,
    message,
    history,
    toolImpl: makeToolImpl(residentId, true),
  });

  const updated = [...history, { role: 'user', content: message }, { role: 'assistant', content: reply }];
  saveHistory(residentId, 'family', updated);
  res.json({ reply });
});

module.exports = router;
