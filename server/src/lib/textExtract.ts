import fs from 'node:fs';
import mammoth from 'mammoth';
import pdfParse from 'pdf-parse';

// Digitally-created PDFs already have a text layer - pull it directly,
// no Mistral call needed (cheapest, most accurate path per the plan).
export async function extractPdfText(filePath: string): Promise<string> {
  const buffer = fs.readFileSync(filePath);
  const result = await pdfParse(buffer);
  return result.text.trim();
}

export async function extractDocxText(filePath: string): Promise<string> {
  const result = await mammoth.extractRawText({ path: filePath });
  return result.value.trim();
}
