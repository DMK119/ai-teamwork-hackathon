// Thin wrapper around the Mistral REST API.
//
// Every function here falls back to a clearly-labelled mock response when
// MISTRAL_API_KEY is not set (or a live call fails), so the rest of the app
// stays fully clickable/demoable without a key, and switches to real calls
// automatically the moment a key is added to server/.env.
//
// Field names follow docs.mistral.ai as of mid-2026 per implementation-plan.md
// Section 3.4/4.2/4.3 — verify against current docs if a call starts failing,
// the plan itself flags these as close-but-verify.

import axios, { type AxiosInstance } from 'axios';
import FormData from 'form-data';

const BASE_URL = 'https://api.mistral.ai';

export interface StructuredNote {
  summary: string;
  key_observations: string[];
  flags: string[];
  discipline: string;
}

export interface ResidentNote {
  id: string;
  discipline: string;
  summary: string;
  key_observations: string[];
  flags: string[];
  sourceFileUrl?: string | null;
  createdAt: string;
}

export interface ChatHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface SearchArgs {
  discipline?: 'nursing' | 'medical' | 'physio' | 'dietetics' | 'other';
}

interface ToolCall {
  id: string;
  function: {
    name: string;
    arguments?: string;
  };
}

interface MistralMessage {
  role: string;
  content: string;
  tool_calls?: ToolCall[];
}

interface ChatResponse {
  choices: Array<{ message: MistralMessage }>;
}

interface OcrResponse {
  pages?: Array<{ markdown?: string }>;
  [key: string]: unknown;
}

export function hasApiKey(): boolean {
  return Boolean(process.env.MISTRAL_API_KEY);
}

function client(): AxiosInstance {
  return axios.create({
    baseURL: BASE_URL,
    headers: { Authorization: `Bearer ${process.env.MISTRAL_API_KEY}` },
    timeout: 30000,
  });
}

async function safeCall<T>(
  label: string,
  fn: () => Promise<T>,
  mockValue: T
): Promise<T> {
  if (!hasApiKey()) {
    console.warn(`[mistral:mock] MISTRAL_API_KEY not set, returning mock for "${label}"`);
    return mockValue;
  }
  try {
    return await fn();
  } catch (err: unknown) {
    const error = err as {
      response?: { data?: unknown };
      message?: string;
    };
    console.error(`[mistral:error] "${label}" failed, falling back to mock:`, error.response?.data || error.message);
    return mockValue;
  }
}

// --- OCR: photo / scanned PDF -> text -------------------------------------

export async function ocrExtract({
  base64,
  mimeType,
  isPdf,
}: {
  base64: string;
  mimeType: string;
  isPdf: boolean;
}): Promise<{ text: string; raw: OcrResponse | null }> {
  const dataUrl = `data:${mimeType};base64,${base64}`;
  const document = isPdf
    ? { type: 'document_url', document_url: dataUrl }
    : { type: 'image_url', image_url: dataUrl };

  return safeCall<{ text: string; raw: OcrResponse | null }>(
    'ocr.process',
    async () => {
      const { data } = await client().post<OcrResponse>('/v1/ocr', {
        model: 'mistral-ocr-latest',
        document,
        include_image_base64: false,
      });
      const text = (data.pages || []).map((p) => p.markdown || '').join('\n\n');
      return { text, raw: data };
    },
    {
      text: '[MOCK OCR] Resident observation captured. Add MISTRAL_API_KEY to server/.env for real OCR extraction.',
      raw: null,
    }
  );
}

// --- Vision: messy whiteboard / mixed content photo ------------------------

export async function visionDescribe({
  base64,
  mimeType,
  prompt,
}: {
  base64: string;
  mimeType: string;
  prompt?: string;
}): Promise<string> {
  return safeCall(
    'chat.complete (pixtral vision)',
    async () => {
      const { data } = await client().post<ChatResponse>('/v1/chat/completions', {
        model: 'pixtral-large-latest',
        messages: [
          {
            role: 'system',
            content:
              'You describe the clinical content of a photographed whiteboard or chart. List only what is visibly written or drawn. Do not infer information that isn\'t shown.',
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt || "Describe what's written, including any resident name, date, or mobility notes visible." },
              { type: 'image_url', image_url: `data:${mimeType};base64,${base64}` },
            ],
          },
        ],
      });
      return data.choices[0].message.content;
    },
    '[MOCK VISION] Whiteboard content would be described here once MISTRAL_API_KEY is set.'
  );
}

// --- Voxtral: audio -> text --------------------------------------------------

export async function transcribeAudio({
  buffer,
  filename,
  mimeType,
}: {
  buffer: Buffer;
  filename: string;
  mimeType: string;
}): Promise<string> {
  return safeCall(
    'audio.transcriptions',
    async () => {
      const form = new FormData();
      form.append('model', 'voxtral-mini-latest');
      form.append('file', buffer, { filename, contentType: mimeType });
      const { data } = await client().post<{ text: string }>('/v1/audio/transcriptions', form, {
        headers: { ...form.getHeaders(), Authorization: `Bearer ${process.env.MISTRAL_API_KEY}` },
      });
      return data.text;
    },
    '[MOCK TRANSCRIPT] Voice note transcript would appear here once MISTRAL_API_KEY is set.'
  );
}

// --- Structuring: raw text -> {summary, key_observations, flags} -----------

export async function structureNote({
  discipline,
  extractedText,
}: {
  discipline: string;
  extractedText: string;
}): Promise<StructuredNote> {
  const mock = {
    summary: extractedText.slice(0, 140),
    key_observations: [extractedText.slice(0, 140)],
    flags: [],
    discipline,
  };

  return safeCall(
    'chat.complete (structure note)',
    async () => {
      const { data } = await client().post<ChatResponse>('/v1/chat/completions', {
        model: 'mistral-small-latest',
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You are a clinical note structuring assistant for an aged care facility. You will be given raw text extracted from a photographed note, document, or voice transcript, plus the discipline of the specialist who produced it. Convert it into JSON with fields: summary (1-2 sentences), key_observations (array of strings), flags (array of anything urgent or needing follow-up), discipline. Do not add any clinical detail that isn\'t present in the source text. If part of the text is unclear or illegible, say so explicitly in key_observations rather than guessing what it might say.',
          },
          {
            role: 'user',
            content: `Discipline: ${discipline}\n\nRaw extracted text:\n${extractedText}`,
          },
        ],
      });
      return JSON.parse(data.choices[0].message.content) as StructuredNote;
    },
    mock
  );
}

// --- Nurse-facing full case summary -----------------------------------------

export async function nurseSummary(notes: ResidentNote[]): Promise<string> {
  return safeCall(
    'chat.complete (nurse summary)',
    async () => {
      const { data } = await client().post<ChatResponse>('/v1/chat/completions', {
        model: 'mistral-medium-latest',
        messages: [
          {
            role: 'system',
            content:
              "You are a clinical case-conference briefing assistant. You will be given a list of structured notes for one resident, each tagged with discipline and timestamp. Produce a briefing organized by discipline, in this order: Nursing, Medical, Allied Health, Other. For each discipline, summarize the most recent relevant observations. End with a 'Cross-disciplinary flags' section listing any apparent contradictions or gaps between disciplines. Cite every claim with the note ID it came from, formatted as [note:ID]. Never invent information not present in the source notes.",
          },
          { role: 'user', content: JSON.stringify(notes) },
        ],
      });
      return data.choices[0].message.content;
    },
    mockNurseSummary(notes)
  );
}

function mockNurseSummary(notes: ResidentNote[]): string {
  if (notes.length === 0) return 'No notes recorded for this resident yet.';
  const lines = notes.map((n) => `- ${n.summary} [note:${n.id}]`);
  return `[MOCK SUMMARY - add MISTRAL_API_KEY for a real cross-disciplinary briefing]\n\n${lines.join('\n')}`;
}

// --- Family-facing plain-language summary -----------------------------------

export async function familySummary(notes: ResidentNote[]): Promise<string> {
  return safeCall(
    'chat.complete (family summary)',
    async () => {
      const { data } = await client().post<ChatResponse>('/v1/chat/completions', {
        model: 'mistral-small-latest',
        messages: [
          {
            role: 'system',
            content:
              "You are a warm, plain-language care update assistant writing for a resident's family. You will be given the same structured clinical notes used for staff. Rewrite them in simple, non-clinical language suitable for someone without medical training. Do not include clinical judgments, diagnoses, predictions, or treatment recommendations. If a note contains something that sounds concerning, describe it factually and note that the care team is monitoring or following up — do not speculate on severity or next steps yourself.",
          },
          { role: 'user', content: JSON.stringify(notes) },
        ],
      });
      return data.choices[0].message.content;
    },
    notes.length === 0
      ? 'No updates yet.'
      : `[MOCK FAMILY SUMMARY - add MISTRAL_API_KEY for a real plain-language update]\n\n${notes.map((n) => `- ${n.summary}`).join('\n')}`
  );
}

// --- Agent chat with function-calling tool loop ------------------------------
// Implemented via standard chat.completions + tools (function calling) rather
// than the separate Agents/Conversations API: function calling is the more
// stable, well-documented surface, and a single-session demo doesn't need
// persistent multi-day agent state — see implementation-plan.md Section 4.4.

const SEARCH_TOOL = {
  type: 'function',
  function: {
    name: 'search_resident_notes',
    description: 'Retrieve structured notes for a resident, optionally filtered by discipline.',
    parameters: {
      type: 'object',
      properties: {
        discipline: { type: 'string', enum: ['nursing', 'medical', 'physio', 'dietetics', 'other'] },
      },
    },
  },
};

export async function agentChat({
  persona,
  message,
  history,
  toolImpl,
}: {
  persona: string;
  message: string;
  history: ChatHistoryMessage[];
  toolImpl: (args: SearchArgs) => ResidentNote[];
}): Promise<string> {
  const messages: unknown[] = [
    { role: 'system', content: persona },
    ...history,
    { role: 'user', content: message },
  ];

  return safeCall(
    'chat.complete (agent)',
    async () => {
      let response = await client().post<ChatResponse>('/v1/chat/completions', {
        model: 'mistral-medium-latest',
        messages,
        tools: [SEARCH_TOOL],
        tool_choice: 'auto',
      });

      let assistantMsg = response.data.choices[0].message;

      if (assistantMsg.tool_calls && assistantMsg.tool_calls.length > 0) {
        messages.push(assistantMsg);
        for (const call of assistantMsg.tool_calls) {
          const args = JSON.parse(call.function.arguments || '{}');
          const result = toolImpl(args);
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            name: call.function.name,
            content: JSON.stringify(result),
          });
        }
        response = await client().post<ChatResponse>('/v1/chat/completions', {
          model: 'mistral-medium-latest',
          messages,
        });
        assistantMsg = response.data.choices[0].message;
      }

      return assistantMsg.content;
    },
    mockAgentReply(message, toolImpl)
  );
}

function mockAgentReply(
  message: string,
  toolImpl: (args: SearchArgs) => ResidentNote[]
): string {
  const notes = toolImpl({});
  if (notes.length === 0) {
    return "[MOCK AGENT - add MISTRAL_API_KEY for real answers] I don't have any notes for this resident yet.";
  }
  return `[MOCK AGENT - add MISTRAL_API_KEY for real answers] Based on ${notes.length} note(s) on file, here's what's recorded: ${notes[0].summary} [note:${notes[0].id}]`;
}
