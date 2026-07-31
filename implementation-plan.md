# Implementation Plan: Aged Care Case-Conference Assistant

Companion to `problem-statement-mindmap.md`. This is the build plan for the residential aged care case-conferencing idea, covering Mistral API usage, mobile framework, architecture, exact prompts, and security requirements.

Note on sourcing: Mistral model/endpoint names below are grounded in docs.mistral.ai as of mid-2026 (verified via search while writing this). Field-level request shapes are close approximations of Mistral's documented API structure — double-check exact field names against docs.mistral.ai before wiring calls in, in case of minor drift.

> **Pivot note (added during the build):** Section 1's plan below - React Native + Expo Go on a physical phone - hit a wall during the hackathon: Expo Go's App Store build lagged behind the npm SDK release, and a downgrade attempt was rejected too, with no reliable way to know in advance which SDK the installed Expo Go client would accept. Getting a real device build working the "proper" way (EAS Build) needs a paid Apple Developer account, which wasn't a same-day option. So the project pivoted to running as a **web app** instead: same React Native codebase, same components, rendered via Expo's web target (React Native Web) rather than through Expo Go. See the root [`README.md`](./README.md) for the actual current setup instructions - the architecture, Mistral integration, data model, and prompts below are otherwise unchanged and still what's implemented.

---

## 1. Mobile framework: React Native + Expo

Decision: React Native with Expo. Not native Swift, not Flutter.

Why:

- Cross-platform in one codebase — you can demo on any judge's phone (iOS or Android) via Expo Go or a QR-code dev build, no App Store review or TestFlight lag, which matters enormously against a ~24-hour window (Friday 12pm hacking start → Saturday 12pm submission, per the schedule).
- Fast iteration loop — hot reload, huge ecosystem of camera/audio/document-picker modules, so you're integrating, not building from primitives.
- Team-friendly — most hackathon teams have more JS/React experience than Swift/Kotlin.

Core Expo modules you'll use:

- `expo-camera` — photo capture (handover notes, medication charts, whiteboards)
- `expo-image-picker` — pick from camera roll as a fallback
- `expo-document-picker` — PDF/DOCX upload
- `expo-av` — audio recording (voice memos)
- `expo-file-system` — local file handling before upload
- `@react-navigation/native` — role-based navigation stacks (Specialist / Nurse / Family)

---

## 2. Roles and access

| Role | What they do | What they see |
|---|---|---|
| Specialist (RN, GP, physio, dietitian) | Uploads observations for a resident during rounds | Their own upload history; no cross-resident view needed for MVP |
| Nurse/Coordinator | Prepares and runs the case conference | Full structured case file, all sources, Nurse Agent chat |
| Family / substitute decision-maker | Stays informed on their relative's care | Plain-language summary only, Family Agent chat, no raw clinical notes |

Role is selected at login (mocked for the hackathon — see Section 6).

---

## 3. Feature 1: Live multi-modal upload

### 3.1 Flow

1. Specialist logs in → selects their role is already set → picks a resident from a list (searchable)
2. Taps "Add observation" → chooses capture type: Photo, Document (PDF/DOCX), Voice note, Video/whiteboard scan
3. Captures/selects the file → app shows an upload progress state
4. Backend processes it (see 3.3) and returns a structured draft
5. Specialist sees a confirm/edit screen before it's saved — this is the human-in-the-loop step judges will want to see (provenance + visible uncertainty)

### 3.2 Media type → Mistral pipeline mapping

| Input | Has a text layer already? | Pipeline |
|---|---|---|
| PDF (digitally created) | Yes | Extract text directly (pdf-parse on the backend) — cheapest, most accurate, no Mistral call needed for extraction |
| PDF (scanned) or photo of a printed form | No | Mistral OCR (`/v1/ocr`, model `mistral-ocr-latest`) |
| Photo of handwriting, a whiteboard, or a medication chart | No | Mistral OCR for text; for messy handwriting or mixed content (diagrams, annotations), also call Pixtral vision chat for interpretation |
| DOCX | Yes | Extract text directly (mammoth npm package converts docx → text/html) — no Mistral call needed |
| Voice note | N/A (audio) | Voxtral transcription (`/v1/audio/transcriptions`, model `voxtral-mini-latest` for batch, or `voxtral-mini-transcribe-realtime-2602` for live) |
| Video/whiteboard walkthrough | N/A (frames) | Extract 1 frame every ~2–3 seconds client-side or server-side, then treat each frame as a photo through the OCR/vision pipeline above |
| Plain screenshot | No | Same as photo — straight to OCR/vision |

This mapping is itself a good technical-execution talking point: you're not routing everything through one model — you're picking the cheapest, most accurate tool per input type, and only reaching for OCR/vision/audio models when the input actually needs them.

### 3.3 Backend endpoint

```
POST /api/upload
Content-Type: multipart/form-data

Body: {
  file: <binary>,
  residentId: string,
  specialistId: string,
  discipline: "nursing" | "medical" | "physio" | "dietetics" | "other",
  mediaType: "photo" | "pdf" | "docx" | "audio" | "video" | "screenshot"
}

Response 200: {
  noteId: string,
  extractedText: string,
  structuredDraft: { summary: string, key_observations: string[], flags: string[] },
  confidence: "high" | "medium" | "low",
  sourceFileUrl: string   // for "View source" later
}
```

Internally, this endpoint:

1. Saves the original file to storage (never discard it — it's the "view source" link)
2. Routes to the correct Mistral pipeline per the table above
3. Passes the raw extracted text through a structuring call (Section 3.4) to produce a consistent JSON shape regardless of input type
4. Returns the draft for the confirm/edit screen — nothing is written to the resident's permanent record until the specialist confirms

### 3.4 Example Mistral calls

OCR call (photo of a handwritten note or scanned form):

```
POST /v1/ocr
{
  "model": "mistral-ocr-latest",
  "document": { "type": "image_url", "image_url": "data:image/jpeg;base64,<...>" },
  "include_image_base64": false
}
```

OCR returns paragraph-level bounding boxes — worth keeping in the response, because it lets the "View source" screen highlight exactly where on the original photo a given piece of text came from, not just link to the whole file.

Vision call for a messier whiteboard photo (Pixtral, when OCR alone isn't enough — e.g. diagrams, arrows, mixed handwriting):

```
POST /v1/chat/completions
{
  "model": "pixtral-large-latest",
  "messages": [
    { "role": "system", "content": "You describe the clinical content of a photographed whiteboard or chart. List only what is visibly written or drawn. Do not infer information that isn't shown." },
    { "role": "user", "content": [
        { "type": "text", "text": "Describe what's written on this whiteboard, including any resident name, date, or mobility notes visible." },
        { "type": "image_url", "image_url": "data:image/jpeg;base64,<...>" }
    ]}
  ]
}
```

Voice note transcription (Voxtral):

```
POST /v1/audio/transcriptions
Content-Type: multipart/form-data
model: voxtral-mini-latest
file: <audio blob>
```

For a "live transcript" feel without building true low-latency streaming: chunk the recording every 5–8 seconds and send each chunk to this endpoint as it's captured, appending the returned text to the screen. This reads as "live" in a demo and is far more reliable to build in 24 hours than a full WebSocket streaming integration (`voxtral-mini-transcribe-realtime-2602` exists for true real-time streaming — treat that as a stretch upgrade, not the MVP path).

Structuring call (turns raw OCR/transcript text into a consistent JSON note, regardless of source):

```
POST /v1/chat/completions
{
  "model": "mistral-small-latest",
  "response_format": { "type": "json_object" },
  "messages": [
    { "role": "system", "content": "You are a clinical note structuring assistant for an aged care facility. You will be given raw text extracted from a photographed note, document, or voice transcript, plus the discipline of the specialist who produced it. Convert it into JSON with fields: summary (1-2 sentences), key_observations (array of strings), flags (array of anything urgent or needing follow-up), discipline. Do not add any clinical detail that isn't present in the source text. If part of the text is unclear or illegible, say so explicitly in key_observations rather than guessing what it might say." },
    { "role": "user", "content": "Discipline: {discipline}\n\nRaw extracted text:\n{extractedText}" }
  ]
}
```

---

## 4. Feature 2: Report summaries + individual agents

### 4.1 Data model

```
Resident       { id, name, room, facilityId }

Note           { id, residentId, specialistId, discipline, mediaType,
                 sourceFileUrl, extractedText, summary, key_observations,
                 flags, confidence, createdAt }

User           { id, name, role: "specialist" | "nurse" | "family", discipline? }

ConversationLog{ id, residentId, agentType: "nurse" | "family", messages[], createdAt }
```

### 4.2 Nurse-facing case summary

Generated (and regenerated) whenever a new note is confirmed for a resident. MVP approach: don't build a vector database for this. A resident realistically has a handful to a few dozen notes before a conference — small enough to pass the full set directly into the model's context window. This is the pragmatic hackathon call: it's simpler, has fewer failure modes, and is easier to demo reliably than standing up embeddings + a vector store under time pressure. Save "proper RAG" for the scale story (Section 8).

```
POST /v1/chat/completions
{
  "model": "mistral-medium-latest",
  "messages": [
    { "role": "system", "content": "You are a clinical case-conference briefing assistant. You will be given a list of structured notes for one resident, each tagged with discipline and timestamp. Produce a briefing organized by discipline, in this order: Nursing, Medical, Allied Health, Other. For each discipline, summarize the most recent relevant observations. End with a 'Cross-disciplinary flags' section listing any apparent contradictions or gaps between disciplines. Cite every claim with the note ID it came from, formatted as [note:ID]. Never invent information not present in the source notes." },
    { "role": "user", "content": "{JSON array of this resident's notes}" }
  ]
}
```

The `[note:ID]` citations are what power "View source" links in the UI — each becomes a tappable link back to `sourceFileUrl`, and (using the OCR bounding box data from Section 3.4) can highlight the exact region of the original image.

### 4.3 Family-facing plain-language summary

Same input, different system prompt — this is the one place where model choice and prompt design directly encodes an ethics decision:

```
{
  "model": "mistral-small-latest",
  "messages": [
    { "role": "system", "content": "You are a warm, plain-language care update assistant writing for a resident's family. You will be given the same structured clinical notes used for staff. Rewrite them in simple, non-clinical language suitable for someone without medical training. Do not include clinical judgments, diagnoses, predictions, or treatment recommendations. If a note contains something that sounds concerning, describe it factually and note that the care team is monitoring or following up — do not speculate on severity or next steps yourself." },
    { "role": "user", "content": "{JSON array of this resident's family-visible notes}" }
  ]
}
```

Note the family-visible filter in the last line — specialists tag whether a note is family-appropriate at upload time (default: visible, with an explicit toggle to mark something staff-only). This is a deliberate, demoable guardrail, not an afterthought.

### 4.4 Agents: Nurse Agent and Family Agent

Use Mistral's Agents & Conversations API (`/v1/agents`, `/v1/conversations`) rather than raw chat completions — it's built for exactly this: a persistent agent with a fixed persona, tool access, and conversation memory per resident.

Nurse Agent — system prompt:

> "You are a clinical assistant supporting a nurse coordinator's case conference preparation for one resident. You have access to a `search_resident_notes` tool that retrieves this resident's structured notes, tagged by discipline and date. Answer only using information returned by that tool, and always cite which note(s) your answer is drawn from. If asked something the notes don't cover, say so plainly rather than guessing. You may point out discrepancies between disciplines. You must never issue a new clinical instruction or medication change — you organize and summarize existing documented information only."

Family Agent — system prompt:

> "You are a warm, plain-language assistant helping a resident's family understand their care updates. You have access to a `search_resident_notes` tool, restricted to notes marked family-visible. Never give medical advice, a diagnosis, or a prognosis. If asked a clinical question outside what's documented, say the care team is the right person to ask and offer to help them get in touch. Keep language simple and reassuring without minimizing genuine concerns."

Tool definition (both agents), shape sketch:

```
{
  "name": "search_resident_notes",
  "description": "Retrieve structured notes for a resident, optionally filtered by discipline or keyword.",
  "parameters": {
    "type": "object",
    "properties": {
      "residentId": { "type": "string" },
      "discipline": { "type": "string", "enum": ["nursing","medical","physio","dietetics","other"] },
      "familyVisibleOnly": { "type": "boolean" }
    },
    "required": ["residentId"]
  }
}
```

The backend implements this tool by querying the Note table (filtered by `familyVisibleOnly: true` for the Family Agent, always) and returning matching notes for the model to reason over.

---

## 5. Feature 3: Security & compliance (mocked, but talking-point-ready)

You don't need to build real auth/encryption for a hackathon demo — you need to show you know what's required and put believable UI moments in front of judges. Concrete screens to include:

| Screen/moment | What it signals |
|---|---|
| Login screen with a role picker + a visual MFA/OTP step (doesn't need to actually verify anything) | Authentication awareness |
| A persistent banner: "Viewing as: Registered Nurse — full clinical access" vs "Viewing as: Family member — summary access only" | Role-based access control (RBAC) |
| A one-time consent popup before a family member's first login: "The resident (or their substitute decision-maker) has consented to this summary being shared" | Consent/capacity handling |
| A small badge: "Encrypted · Data hosted in Australia" on the resident detail screen | Encryption + data residency awareness |
| A mock "Activity log" screen per resident: who viewed/edited what, and when | Audit logging |

Talking points for your slides (don't need to build these, just name them):

- Encryption in transit (TLS) and at rest (AES-256) for anything real
- Compliance targets: Australian Privacy Principles (Privacy Act 1988), Aged Care Quality Standards, and the Notifiable Data Breaches scheme
- Data residency: Australian-region hosting given resident health data
- The human-confirmation step in Section 3.1 as your actual liability answer — the AI never writes to a resident's record unconfirmed, and every output is traceable to a source and a human who approved it

---

## 6. Technical requirements — specific

Frontend (Expo/React Native) dependencies:

```
expo, expo-camera, expo-image-picker, expo-document-picker, expo-av,
expo-file-system, @react-navigation/native, @react-navigation/native-stack,
axios (or fetch), react-native-paper (or similar, for fast clean UI components)
```

Backend (Node/Express) dependencies:

```
express, multer (file upload handling), pdf-parse, mammoth (docx text extraction),
axios (calling Mistral), dotenv, sqlite3 or pg (Postgres) for the DB,
uuid
```

Environment variables:

```
MISTRAL_API_KEY=<never exposed to the client>
DATABASE_URL=
STORAGE_PATH=            # or S3-compatible bucket credentials if you want real object storage
```

Non-functional targets for a smooth demo:

- OCR/vision round trip: aim for <5s so the confirm screen doesn't stall mid-pitch
- Voice chunk transcription: <3s per ~5-8s chunk, so the "live" feel holds up
- Always have a cached/pre-computed fallback response for the exact demo resident, in case live API calls hiccup on venue wifi

---

## 7. Prompt to scaffold this with Claude Code

Paste this into Claude Code (or a similar coding agent) to get a clickable skeleton fast, before wiring in real Mistral calls:

> Build a React Native (Expo) app for a hackathon demo, called [App Name]. Three user roles: Specialist, Nurse/Coordinator, Family — selected via a role picker on a mock login screen (no real auth, just local state), followed by a purely visual MFA/OTP-style popup with no real verification.
>
> Specialist flow: pick a resident from a mock list → choose upload type (Photo, PDF/DOCX, Voice note, Video/screenshot) → upload triggers a POST to a backend `/api/upload` endpoint (multipart form: file, residentId, specialistId, discipline, mediaType) → show a loading state → show the returned structured draft with an edit-before-confirm step.
>
> Nurse flow: resident list → resident detail screen showing a structured summary grouped by discipline, with "View source" links opening the original uploaded file, plus a chat interface ("Nurse Agent") posting to `/api/agent/nurse`.
>
> Family flow: same resident detail pattern but calling `/api/report/family/:residentId` for a plain-language summary, and `/api/agent/family` for its own chat interface with a visibly warmer, simpler tone.
>
> Use React Navigation with role-based stacks. Put the backend as a separate Node/Express project under `/server` in the same repo, with stub endpoints returning mock JSON so the frontend is fully clickable end-to-end before any real Mistral API calls are wired in. Style: clean, calm, high-contrast — this is for aged care/clinical use, avoid clutter and keep touch targets large.

---

## 8. Build order for the hackathon window

Given the schedule (Friday 12:00pm hacking start → Saturday 12:00pm submission ≈ 24 hours), a rough priority order — not a mandate to cut any requested feature, just where to focus if time gets tight:

- Hours 0–2: Repo scaffold (prompt above), navigation between the 3 roles, mock data everywhere
- Hours 2–6: Specialist upload flow, wired to real Mistral OCR for photo + direct text extraction for PDF/DOCX (the single most demoable path)
- Hours 6–10: Nurse report screen + summary generation, "View source" linking
- Hours 10–14: Nurse Agent chat (context-stuffed, not full RAG — see Section 4.2)
- Hours 14–16: Family report + Family Agent (same pattern, different prompt/filter)
- Hours 16–18: Voice note capture + Voxtral transcription (chunked "near-live")
- Hours 18–20: Security/compliance mock screens (Section 5)
- Hours 20–22: Video/whiteboard frame-extraction path if time allows; polish, bug fixes
- Hours 22–24: Rehearse the demo script, prep mock resident data, record a backup clip

---

## 9. Scaling story (for Feasibility + Scalability scoring)

The pipeline (capture → OCR/vision/audio → structure → synthesize → agent) doesn't change per vertical — only the intake template and system prompts do. Swapping "resident" for "NDIS participant" or "patient" and adjusting the discipline list is enough to carry this into palliative care, NDIS planning, or chronic disease GP care plans without a rebuild. That's the answer if a judge asks whether this transfers beyond the one workflow you demoed.
