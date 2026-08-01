import mammoth from 'mammoth';
import pdfParse from 'pdf-parse';

// Digitally-created PDFs already have a text layer - pull it directly,
// no Mistral call needed (cheapest, most accurate path per the plan).
export async function extractPdfText(buffer: Buffer): Promise<string> {
  const result = await pdfParse(buffer);
  return result.text.trim();
}

export async function extractDocxText(buffer: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer });
  return result.value.trim();
}
