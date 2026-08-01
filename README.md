# Care Circle Translator

Care Circle Translator is a local-first pre-conference workspace for residents,
family caregivers, and facility staff. It turns confirmed photos, documents,
handwritten notes, whiteboards, and short voice memos into a source-backed
resident case file. Role-specific Mistral agents answer questions from retrieved,
authorised record entries and link every record finding back to its source.

It is a communication and reconciliation aid. It does not diagnose, prescribe,
choose a current dose, or tell anyone to start, stop, skip, combine, or change a
medicine.

## What the MVP includes

- A combined **Myself and family** entry with a dedicated personal care
  dashboard, an authorised caregiver workspace, and a specialist workspace for
  RN, physiotherapy, dietetics, GP, pharmacy, and coordinator personas.
- Add/remove resident access from the appropriate personal, family, caregiver,
  or specialist workspace. A resident cannot remove their own linked record.
- In-the-moment capture using the device camera or microphone, with photo,
  audio-file, PDF, DOCX, and typed-observation fallbacks.
- Human confirmation before any extracted content enters the case file.
- Original wording and source citations on every structured case-file entry.
- English and Simplified Chinese explanations that preserve medicine names,
  doses, dates, units, and values exactly as confirmed.
- Deterministic cross-discipline checks. Mistral may explain a supplied
  candidate but cannot create a conflict or choose a winning instruction.
- Stable pre-conference briefing packs with a cited AI overview, explicit
  positive findings and concerns when supported, and a local PDF export.
- Permission-scoped resident, family/caregiver, and clinical-staff chat agents
  with durable follow-ups, record retrieval, source links, structured tables,
  numeric trend charts, insufficient-data handling, and urgent-symptom escalation.
- English and Simplified Chinese interface text across the active resident,
  capture, review, translation, and briefing journeys.

The implementation details and staged acceptance criteria are in
[implementation-plan.md](./implementation-plan.md).

## Synthetic demo residents

| Resident | Planted scenario | Expected result |
| --- | --- | --- |
| Margaret Lewis | Two recorded apixaban doses plus ibuprofen | Different dose and possible interaction to confirm |
| Wei Li | English discharge and pharmacy sources | Simplified Chinese explanations with medicine strings preserved |
| George Patel | Dietitian-recorded weight loss without later RN/GP follow-up | Cross-discipline follow-up question in the pre-conference pack |
| Evelyn Hart | Low-confidence medication label | Confirmation remains locked until the uncertain dose is corrected |

Only version-controlled synthetic fixtures are used in fixture mode.

## Architecture

```text
server/                  TypeScript, Express, SQLite, local upload storage
web/                     Expo and React Native Web
e2e/                     Playwright, Axe, desktop and phone acceptance tests
implementation-plan.md   Product, safety, API, and staged delivery contract
```

Node.js 22.5 or newer is required because the server uses `node:sqlite`.

## Install

Install each package from the repository root:

```bash
npm install
npm --prefix server install
npm --prefix web install
cp server/.env.example server/.env
cp web/.env.example web/.env
```

Never commit `server/.env` or place an API key in source control.

## Run the complete offline demo

Keep `FIXTURE_MODE=true` in `server/.env`, then reset the deterministic demo:

```bash
npm run demo:reset
```

Start the API and web app in separate terminals:

```bash
npm run dev:server
```

```bash
npm run dev:web
```

Open `http://localhost:8081`. The API defaults to
`http://localhost:4000`. Resetting fixture mode restores the same four
residents, assignments, seven confirmed captures, one correction-required
draft, and three deterministic reconciliation signals.

Fixture mode does not call Mistral and requires no internet connection. The
medical-advice boundary remains visible in onboarding and source explanations.

Choose **Take or add photo** to open an in-app camera preview and take a JPEG,
or choose **Voice memo** to record through the microphone for up to 60 seconds.
The browser asks for device permission at the moment capture starts and releases
the camera or microphone after capture, cancellation, or navigation. Direct
device capture requires a secure browser context; `localhost` is supported for
local development. Existing photo and audio files remain available as a
fallback when a device is unavailable or permission is denied.

## Mistral processing

Set `FIXTURE_MODE=false` and add `MISTRAL_API_KEY` in `server/.env` to use the
live synthetic path:

- Mistral OCR reads document/image text and confidence blocks.
- A current vision-capable Mistral model provides the photo-context path
  originally designed for Pixtral Large, which Mistral has now deprecated.
- Voxtral transcribes short voice memos.
- A Mistral text model produces schema-constrained structured observations,
  translations, and structured observations.
- The reconciliation text model explains only deterministic candidates
  supplied by the server.
- The clinical-record agent retrieves only records assigned to the active actor,
  preserves conversation context inside that actor/resident boundary, and uses
  the Mistral text model for a role-specific structured answer.
- The briefing agent summarises only confirmed, cited report sources and keeps
  positive findings separate from concerns.

Live failures preserve the draft and return a retryable error. The server never
substitutes fabricated fixture claims for an arbitrary live upload.

Model aliases are configurable in `server/.env`; the final live acceptance
script verifies each alias against the models available to the configured
account before processing any source.

### Synthetic live acceptance

The live smoke script uses an isolated temporary database and upload directory.
It prints model names, timings, and evidence counts only—never the API key or
source wording. Pass it a short synthetic spoken WAV no longer than 60 seconds:

```bash
npm run smoke:live -- /absolute/path/to/synthetic-care-memo.wav
```

On macOS, this creates a disposable synthetic memo suitable for the check:

```bash
say -o /private/tmp/care-circle-live-smoke.aiff "Resident ate half of lunch and drank two hundred millilitres of water."
ffmpeg -y -i /private/tmp/care-circle-live-smoke.aiff -ar 16000 -ac 1 /private/tmp/care-circle-live-smoke.wav
npm run smoke:live -- /private/tmp/care-circle-live-smoke.wav
```

The check lists the account’s current models, then exercises handwriting OCR,
photo vision context, structured confirmation, Voxtral transcription,
caregiver translation, and deterministic-signal explanation through the same
API routes and validators as the app.
Any unavailable model, unresolved uncertainty, schema mismatch, source-string
change, added unsafe direction, or failed confirmation makes the command fail.

## Verification

From the repository root:

```bash
npm run typecheck
npm test
npm --prefix web run build
npm run test:e2e
```

Focused commands:

```bash
npm run test:unit
npm run test:integration
npm run test:e2e:accessibility
```

The E2E harness starts isolated fixture-mode servers, clears the temporary
database and uploads, blocks unexpected browser internet requests, and fails on
console errors, page errors, local request failures, or failed API responses.

## Scope boundary

This is a local synthetic-data MVP. Demo actor selection enforces planted
assignments but is not production authentication. Production identity,
invitations, encryption-at-rest claims, clinical-system integrations, and a
production medication-interaction database are intentionally out of scope.

No deployment, push, or hosted environment is included.
