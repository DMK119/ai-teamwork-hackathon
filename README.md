# Aged Care Case-Conference Assistant

## Problem Statement

How might AI help multi-disciplinary teams make sense of information, present ideas, align on decisions, and review work more effectively?

Full build plan: [`implementation-plan.md`](./implementation-plan.md).

## What this is

A hackathon build for residential aged care case-conferencing. Specialists (RN, GP, physio, dietitian) capture observations by photo, document, or voice during rounds; a Nurse/Coordinator gets a structured, cross-disciplinary briefing with source citations ahead of a case conference; Family members get a plain-language, filtered summary. All AI processing runs through the Mistral API only.

## Repo layout

```
implementation-plan.md   the full build/architecture doc
server/                  Node/Express backend + Mistral integration
mobile/                  Expo (React Native) app - Specialist/Nurse/Family roles
```

## Setup

### 1. Get a Mistral API key
Sign in at [console.mistral.ai](https://console.mistral.ai) → create/select a Workspace → API Keys → Create new key. Copy it immediately (shown once).

### 2. Backend

```bash
cd server
npm install
cp .env.example .env      # paste your real MISTRAL_API_KEY into .env yourself - never into chat/commits
npm start
```

Runs on `http://localhost:4000`. Without a `MISTRAL_API_KEY` set, every Mistral-backed endpoint falls back to clearly-labelled mock responses (`[MOCK OCR]`, `[MOCK SUMMARY]`, etc.) so the app stays fully clickable offline — add the key whenever you're ready to wire in real calls, no code changes needed.

Check `http://localhost:4000/health` — `mistralConfigured: true` confirms the key was picked up.

Uses Node's built-in `node:sqlite` (requires Node ≥ 22.5) instead of the `sqlite3`/`better-sqlite3` packages the plan lists, specifically to avoid a native-compilation step that needs Xcode Command Line Tools — one less thing to get stuck on mid-hackathon. Swap it for Postgres later if you need multi-device shared state instead of a single local file.

### 3. Mobile app

```bash
cd mobile
npm install
npx expo install --fix    # aligns dependency versions to whatever Expo SDK resolves on your machine
npx expo start
```

Scan the QR code with Expo Go. If testing on a physical phone (not a simulator), copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_BASE_URL` to your laptop's LAN IP (e.g. `http://192.168.1.23:4000`) — `localhost` on a phone points at the phone itself, not your laptop.

## Current status vs. the plan's build order (Section 8)

Done:
- Repo scaffold, role-based navigation (Specialist / Nurse / Family), mock login + MFA popup
- Specialist upload flow (photo → OCR, PDF → direct extraction w/ OCR fallback for scans, DOCX → direct extraction, voice → Voxtral transcription) with edit-before-confirm screen
- Nurse case briefing (cross-disciplinary, `[note:ID]` citations → tappable "view source" links) + Nurse Agent chat (function-calling over resident notes)
- Family plain-language summary (family-visible notes only) + Family Agent chat, consent gate
- Security/compliance mock screens: role banner, encryption badge, consent popup, activity log

Not yet built (flagged in the plan as stretch/lower-priority):
- Video/whiteboard frame extraction (`mediaType: "video"` currently returns a clear 501, not a crash)
- Chunked "near-live" voice transcription (current version transcribes the full recording in one call, not streamed chunks)
- Real auth/encryption/data residency — intentionally mocked per Section 5, with talking points, not implementation

## Known deviations from the plan (and why)

- `better-sqlite3` → `node:sqlite`: avoids a native build step requiring Xcode CLT.
- `multer@1.x` → `multer@2.x`, `uuid@9` → `uuid@11`: the plan's exact pinned versions had known moderate-severity advisories; bumped to patched majors with equivalent APIs.
- Nurse/Family agents use standard `chat.completions` + function calling rather than the separate Agents/Conversations API: more stable/documented surface, and a single-session demo doesn't need persistent multi-day agent state.
