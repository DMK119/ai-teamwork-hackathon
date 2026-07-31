const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { v4: uuid } = require('uuid');

const db = require('../db');
const mistral = require('../lib/mistral');
const { extractPdfText, extractDocxText } = require('../lib/textExtract');

const router = express.Router();

const STORAGE_PATH = process.env.STORAGE_PATH || './uploads';
fs.mkdirSync(STORAGE_PATH, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, STORAGE_PATH),
  filename: (req, file, cb) => cb(null, `${uuid()}${path.extname(file.originalname)}`),
});
const upload = multer({ storage, limits: { fileSize: 25 * 1024 * 1024 } });

// POST /api/upload - process a file into a draft. Nothing is persisted yet;
// the specialist confirms/edits before it's written to the resident's record.
router.post('/', upload.single('file'), async (req, res) => {
  const { residentId, specialistId, discipline, mediaType } = req.body;
  const file = req.file;

  if (!file || !residentId || !discipline || !mediaType) {
    return res.status(400).json({ error: 'file, residentId, discipline, and mediaType are required' });
  }

  const sourceFileUrl = `/uploads/${file.filename}`;
  const fullPath = path.join(STORAGE_PATH, file.filename);

  try {
    let extractedText = '';
    let confidence = 'medium';

    if (mediaType === 'pdf') {
      extractedText = await extractPdfText(fullPath);
      if (extractedText.length < 20) {
        // Scanned PDF with no real text layer - fall back to OCR.
        const base64 = fs.readFileSync(fullPath).toString('base64');
        const ocrResult = await mistral.ocrExtract({ base64, mimeType: 'application/pdf', isPdf: true });
        extractedText = ocrResult.text;
        confidence = mistral.hasApiKey() ? 'medium' : 'low';
      } else {
        confidence = 'high';
      }
    } else if (mediaType === 'docx') {
      extractedText = await extractDocxText(fullPath);
      confidence = 'high';
    } else if (mediaType === 'photo' || mediaType === 'screenshot') {
      const base64 = fs.readFileSync(fullPath).toString('base64');
      const ocrResult = await mistral.ocrExtract({ base64, mimeType: file.mimetype, isPdf: false });
      extractedText = ocrResult.text;
      confidence = mistral.hasApiKey() ? 'medium' : 'low';

      // Sparse OCR text likely means handwriting/diagrams - ask vision to help.
      if (extractedText.replace(/\s/g, '').length < 15) {
        const visionText = await mistral.visionDescribe({ base64, mimeType: file.mimetype });
        extractedText = `${extractedText}\n\n[Vision interpretation]\n${visionText}`;
      }
    } else if (mediaType === 'audio') {
      const buffer = fs.readFileSync(fullPath);
      extractedText = await mistral.transcribeAudio({ buffer, filename: file.filename, mimeType: file.mimetype });
      confidence = mistral.hasApiKey() ? 'medium' : 'low';
    } else if (mediaType === 'video') {
      return res.status(501).json({
        error: 'Video/whiteboard frame extraction is a stretch feature not yet wired up (see implementation-plan.md Section 8, hours 20-22).',
      });
    } else {
      return res.status(400).json({ error: `Unsupported mediaType: ${mediaType}` });
    }

    const structuredDraft = await mistral.structureNote({ discipline, extractedText });

    res.json({
      extractedText,
      structuredDraft,
      confidence,
      sourceFileUrl,
      mediaType,
      discipline,
      residentId,
      specialistId,
    });
  } catch (err) {
    console.error('upload processing failed:', err);
    res.status(500).json({ error: 'Failed to process upload', detail: err.message });
  }
});

module.exports = router;
