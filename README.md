# Aged Care Case-Conference Assistant

## Problem Statement

How might AI help multi-disciplinary teams make sense of information, present ideas, align on decisions, and review work more effectively?

Full build plan: [`implementation-plan.md`](./implementation-plan.md) — note it documents the original React Native/Expo Go mobile plan; see the pivot note at the top of that file for why this became a web app instead.

## What this is

A hackathon build for residential aged care case-conferencing. Specialists (RN, GP, physio, dietitian) capture observations by photo, document, or voice during rounds; a Nurse/Coordinator gets a structured, cross-disciplinary briefing with source citations ahead of a case conference; Family members get a plain-language, filtered summary. All AI processing runs through the Mistral API only.

This runs as a **web app** (open it in any browser — desktop or mobile) rather than a native phone app. The UI is still built with React Native + React Native Web (via Expo's web target), which is what lets things like the camera/file/audio-capture flows reuse the same cross-platform component code — it's just no longer installed through Expo Go or an app store.

## Repo layout

```
implementation-plan.md   the full build/architecture doc
server/                  TypeScript Node/Express backend + Mistral integration
web/                     TypeScript Expo (React Native Web) app - Specialist/Nurse/Family roles, runs in a browser
```

## Setup

### 1. Get a Mistral API key
Sign in at [console.mistral.ai](https://console.mistral.ai) → create/select a Workspace → API Keys → Create new key. Copy it immediately (shown once). Paste it into `server/.env` yourself (see below) — never into chat or a commit.

### 2. Backend

```bash
cd server
npm install
cp .env.example .env      # then open .env and paste your real MISTRAL_API_KEY in yourself
npm start
```

Runs on `http://localhost:4000`. Without a `MISTRAL_API_KEY` set, every Mistral-backed endpoint falls back to clearly-labelled mock responses (`[MOCK OCR]`, `[MOCK SUMMARY]`, etc.) so the app stays fully clickable offline — add the key whenever you're ready to wire in real calls, no code changes needed.

Check `http://localhost:4000/health` — `mistralConfigured: true` confirms the key was picked up.

Uses Node's built-in `node:sqlite` (requires Node ≥ 22.5) instead of the `sqlite3`/`better-sqlite3` packages the plan lists, specifically to avoid a native-compilation step that needs Xcode Command Line Tools — one less thing to get stuck on mid-hackathon. Swap it for Postgres later if you need multi-device shared state instead of a single local file.

### 3. Web app

```bash
cd web
npm install
npm start          # runs `expo start --web`, opens automatically in your default browser
```

That's it — no QR code, no Expo Go app, no simulator. If you want to open it from a *different* device than the one running the server (e.g. your phone's browser, to check the layout on a small screen), copy `.env.example` to `.env` in `web/` and set `EXPO_PUBLIC_API_BASE_URL` to the server machine's LAN IP (e.g. `http://192.168.1.23:4000`) — `localhost` on another device points at that device itself, not your server.

For a shareable public URL instead of LAN-only (e.g. demoing over venue wifi with client isolation): `npx expo start --web --tunnel`.

To produce a static production build (deployable to any static host): `npm run build` → outputs to `web/dist`.

## Current status vs. the plan's build order (Section 8)

Done:
- Repo scaffold, role-based navigation (Specialist / Nurse / Family), mock login + MFA popup
- Specialist upload flow (photo → OCR, PDF → direct extraction w/ OCR fallback for scans, DOCX → direct extraction, voice → Voxtral transcription) with edit-before-confirm screen
- Nurse case briefing (cross-disciplinary, `[note:ID]` citations → tappable "view source" links) + Nurse Agent chat (function-calling over resident notes)
- Family plain-language summary (family-visible notes only) + Family Agent chat, consent gate
- Security/compliance mock screens: role banner, encryption badge, consent popup, activity log
- Web platform support: real `File`/`Blob` uploads (not React Native's native-only `{uri,name,type}` shorthand), library-picker fallback for photo capture (live camera launch isn't reliably available in a browser tab)

Not yet built (flagged in the plan as stretch/lower-priority):
- Video/whiteboard frame extraction (`mediaType: "video"` currently returns a clear 501, not a crash)
- Chunked "near-live" voice transcription (current version transcribes the full recording in one call, not streamed chunks)
- Real auth/encryption/data residency — intentionally mocked per Section 5, with talking points, not implementation

## Known deviations from the plan (and why)

- **Web app instead of native mobile app**: the plan's React Native/Expo Go path hit repeated SDK-compatibility walls during the hackathon — Expo Go's App Store build lagged the npm SDK release, then rejected the downgraded version too, with no way to control which SDK the installed Expo Go client supports. Rather than burn more hackathon time chasing exact version matches (or requiring a paid Apple Developer account for a real device build), the same React Native codebase now runs as a web app via Expo's web target — same components, same logic, no app-store/client-version dependency at all.
- `better-sqlite3` → `node:sqlite`: avoids a native build step requiring Xcode CLT.
- `multer@1.x` → `multer@2.x`, `uuid@9` → `uuid@11`: the plan's exact pinned versions had known moderate-severity advisories; bumped to patched majors with equivalent APIs.
- Nurse/Family agents use standard `chat.completions` + function calling rather than the separate Agents/Conversations API: more stable/documented surface, and a single-session demo doesn't need persistent multi-day agent state.
