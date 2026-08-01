# Care Circle Translator — Implementation Status and Completion Plan

_Updated 1 August 2026 after reviewing the server, web app, database schema,
fixtures, unit and integration tests, Playwright journeys, and current
uncommitted scope changes._

## Product outcome

Care Circle Translator is a local-first, source-backed workspace for residents,
family caregivers, and aged-care specialists. It turns confirmed photos,
documents, handwriting, typed observations, and short voice memos into a
structured resident record. It then provides plain-language explanations,
deterministic cross-discipline checks, role-specific record agents, and stable
pre-conference briefing packs.

The product stops at conference preparation. Conference recording, conference
outcomes, decisions, action items, and post-conference workflow are outside the
active MVP.

The safety boundary is unchanged: the app does not diagnose, prescribe, choose
a current instruction, or tell someone to start, stop, skip, combine,
substitute, or change a medicine or treatment.

```mermaid
flowchart LR
    A["Assigned resident workspace"] --> B["Capture or upload source"]
    B --> C["Mistral OCR / vision / transcription / extraction"]
    C --> D["Human review and correction"]
    D --> E["Confirmed source-backed case file"]
    E --> F["English or Simplified Chinese explanation"]
    E --> G["Deterministic reconciliation"]
    E --> H["Permission-scoped record agent"]
    G --> I["Stable pre-conference briefing pack and PDF"]
```

## As-built baseline

The core MVP is implemented. The remaining work is hardening and scope cleanup,
not a greenfield build.

| Capability | Status | Current implementation |
| --- | --- | --- |
| Role and resident model | Implemented | `self`, `caregiver`, and `specialist` demo actors; RN, physiotherapy, dietetics, GP, pharmacy, and coordinator disciplines; assignment-scoped APIs |
| Self and family workspace | Implemented | Personal dashboard, authorised family records, add/remove access, own-record removal protection |
| Capture and confirmation | Implemented | Device camera, microphone, existing image/audio files, PDF, DOCX, and typed observations; 25 MB document and 10 MB/60-second audio limits; 24-hour drafts |
| Source processing | Implemented | Direct PDF/DOCX extraction, Mistral OCR, vision cross-check, Voxtral transcription, structured extraction, fixture-mode equivalents |
| Human safety gate | Implemented | Low-confidence fields lock confirmation; only confirmed captures enter the record; confirmation persists source, claims, provenance, author, and discipline atomically |
| Structured case file | Implemented | Medication, instruction, laboratory, and observation entries; discipline filters; source pages/blocks and audio timestamps |
| Translation | Implemented | English and Simplified Chinese explanations; revision-aware cache; protected medicine, dose, date, unit, and value strings; unsafe-output validation and retry |
| Reconciliation | Implemented | Deterministic candidate generation for medication, follow-up, mobility, dietary/fluid, and acknowledgement rules; Mistral explains supplied candidates only |
| Briefing packs | Implemented | Immutable cited snapshot, AI overview with positives and concerns, discipline sections, medicines, questions, source appendix, and local PDF |
| Role-specific record agent | Implemented, requires final safety hardening | Resident, family/caregiver, and clinical-staff audiences; actor/resident conversation isolation; retrieval, citations, tables, charts, follow-ups, insufficient-data handling, and urgent escalation |
| Interface localization | Substantially implemented | English and Simplified Chinese across the primary journeys; a final hard-coded-copy and error-state audit remains |
| Offline quality gate | Implemented | Fixture-only data, blocked external browser requests, console/request failure checks, Axe coverage, keyboard checks, phone viewport, and simulated 200% zoom |
| Live model acceptance | Pending environment acceptance | Synthetic live smoke script exists for OCR, vision, audio, translation, reconciliation, clinical agent, and briefing summary, but still requires a configured Mistral account |

### Active API contract

- Actors and residents: `GET /api/demo-actors`, `GET|POST /api/residents`,
  `GET|DELETE /api/residents/:id`, `GET /api/residents/:id/activity`.
- Captures and records: `POST /api/captures/ingest`,
  `GET|DELETE /api/captures/drafts/:id`,
  `POST /api/captures/drafts/:id/confirm`, `GET /api/captures/:id`, and
  `POST /api/captures/:id/translate`.
- Case-file and checks: `GET /api/residents/:id/case-file`,
  `GET /api/residents/:id/documents`, `POST /api/residents/:id/reconcile`,
  `GET /api/residents/:id/summary`, and
  `PATCH /api/reconciliation-flags/:id`.
- Briefing packs: `GET|POST /api/residents/:id/briefing-packs`,
  `GET /api/briefing-packs/:id`, and `GET /api/briefing-packs/:id/pdf`.
- Record agents: `GET|POST /api/residents/:id/conversations`,
  `GET /api/conversations/:id`, and `POST /api/conversations/:id/messages`.

Every resident-scoped endpoint requires `X-Demo-Actor-Id` and checks the planted
resident assignment. This is demo authorization, not production identity.

## Synthetic acceptance scenarios

1. **Margaret Lewis — medication reconciliation**
   - Two confirmed apixaban doses and one ibuprofen record.
   - Expected: exactly `different_dose` and `possible_interaction` questions.

2. **Wei Li — multilingual support**
   - English discharge and pharmacy sources.
   - Expected: Simplified Chinese explanations with medicine names, doses,
     dates, units, and values preserved exactly.

3. **George Patel — cross-discipline follow-up**
   - Dietitian-recorded weight loss without a later relevant RN or GP entry.
   - Expected: one `weight_loss_without_follow_up` question with discipline and
     source citations.

4. **Evelyn Hart — capture uncertainty**
   - An uncertain medication-label dose and low-confidence voice phrase.
   - Expected: confirmation remains locked until the source wording is
     corrected.

## Remaining implementation sequence

### Milestone 1 — Finish the pre-conference scope cut

The conference routes and screens have been removed, but conference-era data
structures still exist. Remove the dormant implementation completely so the
stored model and public contracts match the active product.

- Remove `conferences`, `conference_decisions`, `action_items`, and
  `action_item_events` from the SQLite schema and reset fixtures.
- Increment the schema version and verify deterministic rebuild/reset behavior.
- Remove conference request, proposal, decision, action, and status schemas and
  exported TypeScript types.
- Restrict case-file entries and briefing citations to confirmed captures.
- Remove `nextConferenceAt`, `changesSincePreviousConference`,
  `previousConferenceDecisions`, and `unfinishedConferenceActions`; replace the
  first with a neutral optional briefing date only if the UI genuinely needs it.
- Rename `care-conference-briefing.pdf` and remaining care-conference test names
  to pre-conference terminology.
- Remove conference history and activity from fixture seeding and reset tests.
- Retain explicit API tests proving removed conference and action endpoints
  return the standard 404 envelope.

Exit criteria:

- No active server, web, schema, seed, fixture, or contract reference can store
  a conference outcome, decision, or action item.
- A clean demo reset contains only residents, assignments, confirmed and draft
  captures, translations, reconciliation, conversations, briefing packs, and
  activity required by those features.
- Typecheck, all server tests, web build, and all Playwright tests pass.

### Milestone 2 — Harden the role-specific record agent

The record agent is functional and covered by integration/E2E tests, but its
live-model safety checks must reach the same standard as translation and
reconciliation.

- Keep strict structured parsing while accepting only explicitly safe formatting
  drift from current Mistral responses; never recover or invent clinical content.
- Add deterministic post-generation checks for diagnosis, prescribing, and
  medication/treatment-change directions, with one constrained retry and a safe
  failure after the second invalid response.
- Bind each record finding, table row, and chart series to its own retrieved
  source IDs instead of relying on one answer-level citation list.
- Validate every chart number, unit, date, and label against retrieved confirmed
  records before returning it.
- Preserve actor, resident, and conversation isolation on create, list, read, and
  message routes.
- Ensure failed generations do not leave an unmatched user message or partial
  assistant response.
- Expand tests for prompt injection inside source text, unknown citation IDs,
  unsupported numeric claims, unsafe advice, malformed optional visualizations,
  empty retrieval, follow-up context, and urgent wording.

Exit criteria:

- No unvalidated record-specific sentence or numeric visualization is returned.
- Unsafe or ungrounded model output is retried once, then replaced by a stable,
  retryable safe failure.
- Fixture and injected-generator tests cover resident, family/caregiver, and
  clinical-staff audiences.

### Milestone 3 — Complete localization, accessibility, and presentation QA

- Audit every active label, placeholder, loading state, validation message,
  empty state, error, and accessibility label for English and Simplified Chinese.
- Keep original source wording untranslated; translate only interface and
  explanation copy.
- Verify visible focus, keyboard order, screen-reader names/states, no
  colour-only meaning, touch targets, phone widths, and 200% zoom on every active
  screen, including record-agent tables/charts and briefing packs.
- Add E2E coverage for capture failure/retry, empty residents, stale
  reconciliation, failed translation/briefing generation, and draft deletion.
- Render and visually inspect briefing PDFs for Margaret Lewis and George Patel;
  check wrapping, page breaks, citation readability, Unicode, and long source
  wording.
- Reconcile README claims and environment examples with the final schema and
  route surface.

Exit criteria:

- The active English and Chinese journeys contain no unintended English-only UI
  copy.
- Axe, keyboard, responsive, zoom, console, request, and PDF visual checks pass.
- The offline demo can be completed from a clean reset without network access.

### Milestone 4 — Run live synthetic Mistral acceptance

Use only version-controlled or disposable synthetic material. Do not log source
wording or credentials.

- Verify the configured OCR, vision, text, audio, and reconciliation model
  aliases against the models available to the configured account.
- OCR the handwritten note and process one photographed chart/label.
- Transcribe and confirm a voice memo no longer than 60 seconds.
- Generate structured claims, English and Simplified Chinese explanations, one
  deterministic-signal explanation, role-specific record-agent answers, and a
  cited briefing summary.
- Assert exact protected strings, known source IDs, schema validity, grounded
  numeric output, uncertainty handling, and prohibited-direction filters.
- Repeat the complete offline suite after live acceptance.

Exit criteria:

- Every live step passes the same schemas and deterministic safety validators as
  fixture mode.
- Any unresolved uncertainty, unknown citation, changed protected value,
  unsupported number, unsafe direction, or schema mismatch blocks acceptance.
- An upstream outage is reported separately and is waived only by the user.

## Release gate

Run from a clean fixture reset:

```bash
npm run demo:reset
npm run typecheck
npm test
npm --prefix web run build
npm run test:e2e
```

Then run the live synthetic check when credentials are intentionally provided:

```bash
npm run smoke:live -- /absolute/path/to/synthetic-care-memo.wav
```

Release is complete only when:

- The stored schema and TypeScript contracts contain no post-conference model.
- Only confirmed human-reviewed sources enter the resident case file.
- Every record finding, translation, reconciliation signal, chart, and briefing
  statement is source-backed and permission-scoped.
- AI-generated output passes deterministic grounding and prohibited-advice
  validation.
- The four planted residents produce their exact expected outcomes.
- English and Simplified Chinese, accessibility, phone, zoom, PDF, reset, and
  offline-network checks pass.
- Live synthetic acceptance passes or the user explicitly waives only a verified
  upstream outage.

## Exclusions

- Production authentication, invitations, or authorization.
- Real resident, patient, or caregiver data.
- EHR, pharmacy, pathology, scheduling, or other clinical-system integrations.
- Clinical decision support or comprehensive medication-interaction checking.
- Diagnosis, treatment recommendations, or medication-change instructions.
- Conference recording, outcomes, decisions, or action-item management.
- Background recording or ambient surveillance.
- Production encryption, regulatory-compliance, or deployment claims.
- Deployment, push, pull request, or external publication.
