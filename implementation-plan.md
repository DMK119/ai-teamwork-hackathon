# Care Circle Translator MVP Implementation Plan — Revised

This plan supersedes the patient/caregiver-only direction. “Specialist” becomes the third role, covering facility staff such as RNs, physiotherapists, dietitians, GPs, and conference coordinators.

The four committed foundation stages remain reusable. The current Stage 5 reconciliation work is uncommitted and will be adapted to the resident/discipline model before committing.

## Product model

The app has three entry roles:

- **Managing my care:** opens the user’s own record.
- **Family caregiver:** shows a list of linked residents they support.
- **Facility staff / specialist:** shows assigned residents and records the staff member’s discipline.

Terminology changes by audience:

- Staff screens use **Residents**.
- Caregiver screens use **People I support**.
- The database uses `resident`.

```mermaid
flowchart LR
    A["Capture photo, document, or voice memo"] --> B{"Media type"}
    B -->|"Document / handwriting"| C["Mistral OCR + Pixtral"]
    B -->|"Voice memo"| D["Voxtral transcription"]
    C --> E["Human confirmation"]
    D --> E
    E --> F["Structured resident case file"]
    F --> G["Deterministic cross-discipline checks"]
    G --> H["Conference briefing pack"]
    H --> I["Confirmed decisions and action items"]
    I --> F
```

## Technical contract

Retain Expo, Express, SQLite, local files, and Mistral.

Replace the case-only model with:

- Residents.
- Demo actors and resident assignments.
- Specialist disciplines.
- Captures and capture drafts.
- Confirmed observations and structured claims.
- Documents and translations.
- Reconciliation runs and source-backed flags.
- Conferences, decisions, action items, and briefing packs.
- Activity events.

No production authentication claims will be made. A demo actor identifies the selected persona, while APIs enforce the planted resident assignments.

### Core APIs

- `GET /api/demo-actors`
- `GET /api/residents`
- `GET /api/residents/:id`
- `GET /api/residents/:id/case-file`
- `GET /api/residents/:id/activity`
- `POST /api/captures/ingest`
- `GET|DELETE /api/captures/drafts/:id`
- `POST /api/captures/drafts/:id/confirm`
- `GET /api/captures/:id`
- `POST /api/captures/:id/translate`
- `POST /api/residents/:id/reconcile`
- `GET /api/residents/:id/summary`
- `PATCH /api/reconciliation-flags/:id`
- `POST /api/residents/:id/briefing-packs`
- `GET /api/briefing-packs/:id`
- `POST /api/residents/:id/conferences`
- `POST /api/conferences/:id/process-notes`
- `POST /api/conferences/:id/confirm-outcomes`
- `PATCH /api/action-items/:id`

## Synthetic residents

1. **Resident A — Medication reconciliation**
   - GP and RN records contain two apixaban doses.
   - Another discipline records ibuprofen.
   - Expected: `different_dose` and `possible_interaction`.

2. **Resident B — Multilingual caregiver support**
   - Caregiver-linked resident.
   - English sources rendered with Simplified Chinese explanations.
   - Medicine names, doses, dates, units, and values remain unchanged.

3. **Resident C — Cross-discipline follow-up**
   - Dietitian records weight loss.
   - Later RN and GP records contain no documented follow-up.
   - Expected: `missing_follow_up` with discipline and source citations.

4. **Resident D — Capture uncertainty**
   - Handwritten medication chart contains an uncertain dose.
   - A short voice memo contains a low-confidence phrase.
   - Both must be corrected before entering the case file.

## Stage 5 — Resident model and three-role experience

- Add `self`, `caregiver`, and `specialist` personas.
- Add specialist disciplines: RN, physiotherapy, dietetics, GP, pharmacy, and coordinator.
- Replace care cases with residents and assignments.
- Specialist sees assigned residents.
- Caregiver sees all linked residents—not a single hard-coded case.
- Self-managed users see only their own record.
- Build resident cards with recent observations, medicines, open signals, and next conference.
- Preserve the existing document upload and translation work inside resident profiles.
- Adapt the uncommitted reconciliation contracts from `caseId` to `residentId`.

Exit review:

- E2E covers all three personas.
- Specialist and caregiver open every assigned resident.
- Unassigned residents are absent from their lists and rejected by the API.
- Review senior-friendly caregiver copy and fast staff navigation.
- Publish the stage review, create one focused stage commit, then continue.

## Stage 6 — In-the-moment photo and voice capture

- Add a prominent **Capture observation** action to resident profiles.
- Support:
  - In-app camera preview and shutter using the device camera.
  - Existing photo upload.
  - PDF/DOCX.
  - In-app microphone recording with an automatic 60-second stop.
  - Existing audio-file upload.
  - Brief typed observation.
- Request camera or microphone permission only when capture starts, release the
  device stream after capture or navigation, and keep file fallbacks available
  for unsupported browsers or denied permissions.
- Automatically attach resident, staff discipline, author, and timestamp.
- Use direct extraction for digital files.
- Use Mistral OCR for scanned text and handwriting.
- Use Pixtral for visible whiteboard, chart, and label context.
- Use Voxtral for voice transcription.
- Never infer medicine identity from pill appearance.
- Store raw text/transcript, blocks, timestamps, confidence, and provenance.
- Present one unified confirmation screen for every media type.
- Low-confidence fields block confirmation until corrected.
- Unconfirmed captures never enter the resident’s case file.

Exit review:

- Integration tests cover every media route, file validation, audio limits, model failures, deletion, expiry, and atomic confirmation.
- E2E captures from synthetic camera and microphone streams, covers permission
  denial, and retains the handwritten-note and uploaded-voice journeys.
- Review capture time, touch targets, correction workflow, and privacy copy.
- Publish the stage review, create one focused stage commit, then continue.

## Stage 7 — Structured case file organized by discipline

- Convert confirmed captures into structured entries:
  - Medication observations.
  - Nutrition and weight.
  - Mobility and falls.
  - Symptoms and general observations.
  - Tests and monitoring.
  - Appointments and referrals.
  - Care instructions.
- Display a resident timeline and discipline-specific sections.
- Preserve original wording beside any plain-language explanation.
- Provide English and Simplified Chinese caregiver explanations.
- Every entry links to the original capture, page/block, transcript timestamp, author, and discipline.
- Automatically refresh the case file after confirmation.
- “Continuous” means after confirmed captures—not unreviewed background inference.

Exit review:

- Tests prove every structured entry maps to a confirmed capture.
- Medicine names, doses, units, dates, weights, and lab values remain exact.
- E2E filters one resident by RN, GP, dietitian, and physiotherapy.
- Review empty, loading, model-failure, and stale-output states.
- Publish the stage review, create one focused stage commit, then continue.

## Stage 8 — Cross-discipline reconciliation

Adapt and complete the current deterministic reconciliation engine.

Rules include:

- Different medication dose.
- Different frequency.
- Conflicting timing or food instruction.
- Start/discontinue conflict.
- Possible duplicate medicine.
- Versioned medication-interaction rules.
- Overdue test or appointment.
- Dietitian-recorded weight loss without subsequent RN/GP follow-up.
- Mobility concern without a documented physiotherapy response.
- Conflicting dietary or fluid instructions.
- Action assigned but not acknowledged by the responsible discipline.

Mistral may explain supplied candidates but cannot create candidates or select a winning instruction.

Every signal includes:

- Resident ID.
- Capture and claim IDs.
- Disciplines involved.
- Original wording.
- Interaction-rule provenance where applicable.
- A neutral question for the care team.

Exit review:

- Unit tests cover every rule, aliases, symmetry, discipline boundaries, and false positives.
- Residents A–D produce exactly their planted outcomes.
- No generated sentence tells anyone to alter medication or treatment.
- Publish the stage review, create one focused stage commit, then continue.

## Stage 9 — Conference briefing pack

- Generate a source-backed briefing pack from confirmed records.
- Include:
  - Resident snapshot.
  - Changes since the previous conference.
  - Discipline-by-discipline summaries.
  - Documented medicines.
  - Open contradictions and missing follow-ups.
  - Overdue and upcoming actions.
  - Questions requiring team confirmation.
  - Source appendix.
- Create a stable snapshot so later captures do not silently alter an existing pack.
- Render an accessible screen view and local PDF export.
- Exclude unresolved draft captures.
- Mark AI-written prose as a summary of confirmed records.

Exit review:

- Every pack statement cites a capture or structured claim.
- E2E generates and opens a pack for Residents A and C.
- PDF rendering is visually inspected.
- Review pack length, conference usefulness, and prohibited advice.
- Publish the stage review, create one focused stage commit, then continue.

## Stage 10 — Conference outcomes and action logging

- Start a conference from the resident profile or briefing pack.
- Capture conference notes by text or voice.
- Voxtral transcribes voice; uncertain transcript segments require correction.
- Extract proposed:
  - Decisions.
  - Action items.
  - Responsible discipline/person.
  - Due date.
  - Source discussion item.
- Require coordinator confirmation before saving anything.
- Log confirmed decisions and actions into the resident’s case file.
- Action states: `open`, `acknowledged`, `completed`, `cancelled`.
- The next briefing pack includes previous decisions and unfinished actions.

Exit review:

- Tests prove unconfirmed AI proposals never become actions.
- E2E records a conference, confirms outcomes, completes an action, and generates the next pack.
- Review audit history, ownership wording, and date preservation.
- Publish the stage review, create one focused stage commit, then continue.

## Stage 11 — Complete offline E2E and accessibility hardening

Run the entire MVP in fixture mode without network access.

Required journeys:

- Specialist selects a discipline, opens a resident, captures handwriting and voice, corrects uncertainty, and confirms.
- Caregiver sees a list of linked residents and opens translated source-backed information.
- Self-managed user sees only their own record.
- Resident A exposes the medication hidden signal.
- Resident C exposes the cross-discipline missing follow-up.
- Coordinator generates a briefing pack and records conference outcomes.
- Database reset restores the same residents, assignments, captures, signals, and conference history.

Add:

- Axe checks.
- Keyboard-only operation.
- Phone and desktop viewports.
- 200% zoom.
- Visible focus.
- No colour-only meaning.
- Console and failed-request checks.
- Dead legacy code removal.
- Revised README and environment examples.

Exit review:

- All unit, integration, build, accessibility, and E2E checks pass from a clean reset.
- Review capture speed and complete demo timing.
- Publish the stage review, create one focused stage commit, then continue.

## Stage 12 — Live Mistral, Pixtral, and Voxtral acceptance

Using only synthetic material:

- OCR one handwritten note.
- Process one whiteboard or medication-chart photo with Pixtral.
- Transcribe one short voice memo with Voxtral.
- Extract and confirm structured observations.
- Translate one caregiver-facing source.
- Explain one deterministic cross-discipline signal.
- Process one conference memo into proposed actions.

Verify the current environment-configured model aliases and apply the same schemas and safety validators used in fixture mode.

Exit review:

- Repeat the entire offline suite afterward.
- Report request outcomes without credentials.
- Treat schema or safety failures as blockers.
- An upstream outage may be waived only by the user.
- Publish the final review and create the final stage commit.
- Do not deploy, push, or open a PR.

## Global acceptance criteria

- Specialist is a visible third role.
- Specialists and caregivers receive resident lists based on assignments.
- A staff member can begin capture from a resident profile with minimal metadata entry.
- Photos, handwriting, whiteboards, documents, and voice memos are supported.
- No unconfirmed AI extraction enters the case file.
- Every case-file statement, signal, decision, and action has source provenance.
- AI never diagnoses or recommends treatment or medication changes.
- Contradictory medication claims never become ordinary action items.
- Conference actions require human confirmation.
- The next conference retains prior decisions and unfinished work.
- The full automated demo works offline with synthetic data.

## Exclusions

- Real authentication or production authorization.
- Real resident or patient data.
- EHR, pharmacy, or clinical-system integrations.
- Clinical decision support or comprehensive interaction checking.
- Automated treatment recommendations.
- Background recording or ambient surveillance.
- Production encryption or regulatory-compliance claims.
- Deployment or external publication.
