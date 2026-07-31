const fs = require('fs');
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');

// Digitally-created PDFs already have a text layer - pull it directly,
// no Mistral call needed (cheapest, most accurate path per the plan).
async function extractPdfText(filePath) {
  const buffer = fs.readFileSync(filePath);
  const result = await pdfParse(buffer);
  return result.text.trim();
}

async function extractDocxText(filePath) {
  const result = await mammoth.extractRawText({ path: filePath });
  return result.value.trim();
}

module.exports = { extractPdfText, extractDocxText };
