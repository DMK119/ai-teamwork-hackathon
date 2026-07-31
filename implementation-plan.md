# Implementation Plan: Care Circle Translator

This document replaces the original aged-care case-conference plan. The repository began as a three-role clinical case-conferencing app, then pivoted from Expo Go to Expo Web. The product has now pivoted again: the target is a patient-and-caregiver communication and medication-reconciliation aid for older adults managing care across multiple clinicians.

The existing code is a starting point, not the finished implementation described below. Section 12 maps the current files to the new product and makes the remaining work explicit.

---

## 1. Product definition

### One-line pitch

Care Circle Translator turns the pile of paper produced by disconnected medical visits into a source-backed, plain-language care summary, then surfaces questions the patient or caregiver should confirm with a doctor or pharmacist.

### Target audience

Primary users:

- Adults aged 65+ managing at least two chronic conditions
- People taking five or more regular medicines
- Family members or informal caregivers helping them understand and reconcile care
- Multilingual households that receive clinical material in a language or reading level that is difficult to use

### Problem

The patient is often the only person carrying information between a GP, specialists, hospitals and pharmacies. Each document may be locally correct while the combined set contains:

- Duplicate or apparently interacting medicines
- Different doses or timing instructions for the same medicine
- Conflicting food instructions
- A medicine that one document starts and another appears to stop
- A follow-up, test or referral that disappears between visits
- Important instructions expressed in language the patient cannot easily understand

Use evidence carefully in the pitch. Do not repeat an unsupported “40% have low health literacy” statistic. Stronger, directly citable CDC figures say that among adults over 60, 71% had difficulty using print materials, 80% had difficulty using forms or charts, and 68% had difficulty interpreting numbers. AHRQ describes polypharmacy—commonly five or more medicines—as a preventable risk factor for adverse drug events.

Sources:

- [CDC: Importance of Health Literacy for Older Adults](https://www.cdc.gov/health-literacy/php/older-adults/importance-health-literacy.html)
- [CDC: Challenges Affecting Health Literacy of Older Adults](https://www.cdc.gov/health-literacy/php/older-adults/understanding-challenges.html)
- [AHRQ PSNet: Topics in Medication Safety](https://psnet.ahrq.gov/perspective/annual-perspective-topics-medication-safety)
- [AHRQ PSNet: Medication Errors and Adverse Drug Events](https://psnet.ahrq.gov/primer/medication-errors-and-adverse-drug-events)

### Product promise

After uploading several documents, the user receives:

1. A faithful plain-language explanation of each document
2. A combined “what my records say” summary
3. A checklist containing only actions explicitly present in confirmed source documents
4. A short “ask your doctor or pharmacist” list for conflicts and unresolved questions
5. A source link for every medicine, instruction, date and flag

---

## 2. Safety boundary

This boundary must be visible in the product and stated early in the pitch:

> Care Circle Translator is a communication and reconciliation aid. It does not diagnose, prescribe, recommend a dose, or tell anyone to start, stop or change a medicine. Confirm medication questions with a doctor or pharmacist.

### Required behaviour

- Preserve medicine names, doses, units, dates and measured values exactly as written.
- Clearly distinguish source facts from generated explanation.
- Cite the document behind every claim.
- Mark uncertain OCR text instead of guessing.
- Present conflicts as questions requiring confirmation.
- Never merge conflicting instructions into a single “best” instruction.
- Never infer a medicine from pill colour, shape or appearance. Vision may read visible label text only.
- Never calculate or propose a new dose.
- Never interpret a laboratory result as a diagnosis.
- Never tell the user to start, stop, skip, substitute or combine medicines.
- If an action is shown in the checklist, label which clinician document stated it.
- Keep the original clinical wording available beside the translation.

### Medication-interaction rule

The language model must not be treated as an authoritative drug-interaction database.

For the hackathon:

- Use a tiny, version-controlled set of interaction rules solely for the synthetic demo cases.
- Verify each planted rule against an authoritative medication reference before the presentation.
- Label the result “Possible interaction to confirm,” never “unsafe combination.”
- Have the model explain a supplied rule in plain language; do not ask it to invent interaction knowledge from memory.

For production:

- Replace the demo rules with a licensed or authoritative medication knowledge service.
- Record the rule source and version on every interaction flag.
- Require clinical governance and pharmacist review before public use.

---

## 3. MVP user journey

The old Specialist, Nurse and Family role stacks are no longer the product model.

The MVP has one shared care-circle workspace. At entry, the user chooses:

- “I am managing my care”
- “I am helping someone manage their care”

Both choices use the same features in the hackathon build. The selection changes onboarding language only; it is not real authentication.

### Primary flow

1. Open a synthetic care-circle case.
2. Choose a preferred output language.
3. Upload or photograph a document.
4. Select or confirm its type:
   - After-visit summary
   - Discharge summary
   - Prescription or pharmacy label
   - Pill-bottle label
   - Laboratory result
   - Referral or follow-up instruction
   - Other
5. Review the extracted text and structured claims.
6. Correct OCR errors and confirm the document.
7. Generate or refresh reconciliation across all confirmed documents.
8. Read:
   - Plain-language summary
   - Confirmed action checklist
   - Possible conflicts
   - Questions to ask
9. Open any source citation to verify the original.

### Core screens

1. **Welcome / care-circle picker**
   - Patient or caregiver framing
   - Preferred language
   - Persistent “Demo data only · Not medical advice” notice

2. **Care-circle home**
   - Document count and latest update
   - Add document
   - Current medicines as documented, not as clinically verified
   - Reconciliation status

3. **Document upload**
   - Camera/library and file upload
   - Document type
   - Provider or specialty, if known
   - Document date, if known

4. **Review extraction**
   - Original source preview
   - OCR confidence and uncertain spans
   - Editable structured claims
   - Human confirmation before persistence

5. **Document translation**
   - Plain-language explanation
   - Preferred-language output
   - Original wording available on demand
   - Source citations

6. **Care-circle reconciliation**
   - “What all documents say”
   - Action checklist
   - Possible conflicts
   - “Ask your doctor or pharmacist” questions
   - Source documents shown on every item

7. **Source viewer**
   - Original image or document
   - Highlight the block or page supporting the selected claim when available

Agent chat is a stretch feature. It should not displace the deterministic reconciliation demo.

---

## 4. Technical architecture

Keep the current web-first architecture:

```text
Expo + React Native Web (TypeScript)
        |
        | HTTPS/JSON + multipart uploads
        v
Node.js + Express (TypeScript)
        |
        +-- SQLite for hackathon state
        +-- local source-file storage
        +-- deterministic reconciliation rules
        +-- Mistral REST API
              |-- Document AI / OCR
              |-- vision for photographed labels
              |-- structured extraction
              |-- translation and plain-language rewriting
              `-- reconciliation explanation
```

### Why web-first

- Avoid Expo Go and app-store SDK compatibility problems.
- Run on a laptop or phone browser with the same code.
- Preserve the existing React Native components and upload implementation.
- Make the demo accessible from a QR code or shared URL later.

### Current stack to retain

Frontend:

- Expo
- React Native and React Native Web
- React Navigation
- Axios
- Expo Image Picker, Document Picker and Audio where still useful

Backend:

- Node.js 22.5+
- Express
- Multer
- `node:sqlite`
- `pdf-parse` and Mammoth for direct text extraction where appropriate
- Axios and `form-data` for Mistral REST requests

### Mistral model configuration

Do not scatter model IDs through route code. Make them environment variables with current aliases as defaults:

```env
MISTRAL_API_KEY=
MISTRAL_OCR_MODEL=mistral-ocr-latest
MISTRAL_VISION_MODEL=mistral-small-latest
MISTRAL_TEXT_MODEL=mistral-small-latest
MISTRAL_RECONCILIATION_MODEL=mistral-medium-latest
```

Use current aliases for the hackathon, verify them before the demo, and pin versions for any production deployment.

Relevant current capabilities:

- Mistral Document AI supports OCR, structural blocks, bounding boxes, confidence scores and structured document annotations.
- Vision-capable chat models can inspect a photographed label.
- JSON Schema structured outputs are preferable to loosely parsed JSON mode.

Official references:

- [Mistral Document AI OCR](https://docs.mistral.ai/studio-api/document-processing/basic_ocr)
- [Mistral Document Annotations](https://docs.mistral.ai/studio-api/document-processing/annotations)
- [Mistral Structured Outputs](https://docs.mistral.ai/studio-api/conversations/structured-output)
- [Mistral Vision](https://docs.mistral.ai/studio-api/conversations/vision)

---

## 5. Ingestion and extraction pipeline

### Input routing

| Input | Preferred path |
|---|---|
| Digital PDF with usable text | Extract text directly; use OCR only for layout, provenance or poor extraction |
| Scanned PDF | Mistral OCR |
| Photo of printed paperwork | Mistral OCR |
| Prescription or pill-bottle label | OCR first, then vision if layout or label context needs interpretation |
| Handwritten instruction | OCR with confidence/blocks; force human review of uncertain fields |
| DOCX | Direct extraction with Mammoth |
| Lab printout | OCR/direct extraction; preserve values and units without interpretation |

### Processing stages

1. Validate file extension, MIME type and size.
2. Save the original to draft storage.
3. Extract text.
4. Preserve page/block provenance and OCR confidence.
5. Classify the document type.
6. Extract structured claims using a strict JSON Schema.
7. Return a draft to the review screen.
8. Persist claims only after human confirmation.
9. Delete abandoned drafts after a short expiry.
10. Trigger reconciliation after confirmation.

The current code performs OCR and structuring as separate calls. Keep that two-stage path for the first migration because it already works. Document annotations can later combine extraction and schema generation once the basic product is stable.

### Draft response

```json
{
  "draftId": "draft-uuid",
  "caseId": "case-001",
  "documentType": "prescription_label",
  "sourceFileUrl": "/uploads/draft-uuid.jpg",
  "rawText": "Visible text exactly as extracted",
  "confidence": {
    "overall": "medium",
    "uncertainFields": ["dose"]
  },
  "claims": {
    "medications": [],
    "instructions": [],
    "followUps": [],
    "labResults": []
  },
  "provenance": []
}
```

### Structured-claim schema

```text
MedicationClaim {
  id,
  documentId,
  nameAsWritten,
  normalizedName?,
  doseAsWritten?,
  route?,
  frequencyAsWritten?,
  timingAsWritten?,
  foodInstruction?,
  status: "start" | "continue" | "stop" | "unclear",
  indicationAsWritten?,
  prescriberAsWritten?,
  confidence,
  sourcePage?,
  sourceBlockIds[]
}

CareInstructionClaim {
  id,
  documentId,
  instructionAsWritten,
  category: "medication" | "monitoring" | "appointment" | "test" | "referral" | "other",
  dueDateAsWritten?,
  responsiblePartyAsWritten?,
  confidence,
  sourceBlockIds[]
}

LabResultClaim {
  id,
  documentId,
  testNameAsWritten,
  valueAsWritten,
  unitAsWritten?,
  referenceRangeAsWritten?,
  collectionDateAsWritten?,
  confidence,
  sourceBlockIds[]
}
```

Normalization must never overwrite the original text. It exists only to compare claims; the UI always retains `nameAsWritten`, `doseAsWritten` and other source wording.

---

## 6. Translation and plain-language output

### Requirements

- Target approximately a sixth-grade reading level for English.
- Use short sentences, familiar words and one instruction per line.
- Preserve medicine names, doses, units, dates and lab values exactly.
- Never translate brand or generic medicine names into a different medicine name.
- Keep English/source medicine wording visible even when the explanation is translated.
- Separate “what the document says” from “what to ask.”
- Do not add actions, warnings or clinical meaning absent from the source.
- If no direct equivalent exists in the target language, keep the source term and add a simple explanation.

Readability scoring is a quality signal, not a safety guarantee. English readability formulas do not transfer cleanly to every language, so multilingual outputs need native-speaker review before production.

### Translation output shape

```json
{
  "language": "en",
  "documentSummary": "Plain-language explanation",
  "medicinesMentioned": [
    {
      "claimId": "claim-1",
      "plainLanguage": "This document says to continue ...",
      "sourceDocumentId": "doc-1"
    }
  ],
  "actionsFromSource": [
    {
      "text": "Book the blood test by 12 August.",
      "sourceDocumentId": "doc-1",
      "sourceClaimId": "instruction-1"
    }
  ],
  "unclearItems": []
}
```

### Translation prompt

```text
You are rewriting a confirmed medical document for an older adult and their
caregiver. Write in {targetLanguage} using short, plain sentences.

Rules:
- Explain only information present in the supplied confirmed claims.
- Preserve every medicine name, dose, unit, date and measured value exactly.
- Do not diagnose, interpret lab values, recommend treatment or create a new
  instruction.
- Do not resolve contradictions.
- Prefix each action with "This document says..." or equivalent language.
- If a field is unclear, label it unclear.
- Return JSON matching the supplied schema.
```

---

## 7. Reconciliation

Reconciliation compares confirmed claims, not raw OCR text.

### Two-layer design

#### Layer 1: deterministic candidate generation

Code produces candidates for:

- Same normalized medicine with different doses
- Same medicine with different frequencies
- Same medicine marked both `start`/`continue` and `stop`
- Conflicting food or timing phrases
- Apparently duplicated medicine names
- A follow-up date that has passed without a later document confirming completion
- A medication pair matching a versioned demo interaction rule

Deterministic comparisons make the planted demo conflict guaranteed and testable.

#### Layer 2: Mistral explanation

The model receives only:

- Confirmed structured claims
- Candidate conflicts from Layer 1
- Source document metadata
- Any supplied interaction rule and its reference

It converts candidates into plain-language flags and questions. It may identify an information gap, but it may not invent a pharmacological interaction or resolve the conflict.

### Reconciliation flag

```text
ReconciliationFlag {
  id,
  caseId,
  type:
    "different_dose" |
    "different_frequency" |
    "conflicting_timing" |
    "start_stop_conflict" |
    "possible_duplicate" |
    "possible_interaction" |
    "missing_follow_up" |
    "unclear_source",
  reviewPriority: "high" | "medium" | "low",
  headline,
  explanation,
  questionToAsk,
  documentIds[],
  claimIds[],
  ruleSource?,
  status: "open" | "confirmed" | "dismissed",
  createdAt
}
```

`reviewPriority` is UI ordering, not a clinical severity score.

### Reconciliation prompt

```text
You are a communication and record-reconciliation assistant.

You will receive confirmed claims from several medical documents and a list of
candidate conflicts produced by code. Explain each candidate in plain language.

Rules:
- Never tell the user to start, stop or change a medicine.
- Never choose which source is correct.
- Never create a drug interaction that is not supplied in candidateConflicts.
- Cite every statement with documentId and claimId.
- End each flag with one concrete question for a doctor or pharmacist.
- Say "possible" or "appears different" rather than asserting clinical harm.
- Return JSON matching the supplied schema.
```

### Action checklist rules

The action checklist is not generated advice. It is a reorganized view of confirmed `CareInstructionClaim` records.

Allowed:

- “The GP note says to book a blood test by 12 August.”
- “The discharge summary says to arrange a follow-up appointment.”

Not allowed:

- “Stop taking this medicine.”
- “Avoid this combination.”
- “Change to a lower dose.”
- Any new deadline, dose or treatment recommendation.

When sources conflict, remove the item from the normal checklist and place it in “Questions to confirm.”

---

## 8. Data model

```text
CareCase {
  id,
  displayName,
  preferredLanguage,
  createdAt
}

Document {
  id,
  caseId,
  documentType,
  providerAsWritten?,
  specialtyAsWritten?,
  documentDateAsWritten?,
  sourceFileUrl,
  rawText,
  extractionConfidence,
  status: "draft" | "confirmed",
  confirmedAt?,
  createdAt
}

MedicationClaim { ...Section 5 }
CareInstructionClaim { ...Section 5 }
LabResultClaim { ...Section 5 }
Translation { documentId, language, outputJson, model, createdAt }
ReconciliationRun { id, caseId, inputDocumentIds, model, createdAt }
ReconciliationFlag { ...Section 7 }
InteractionRule { id, medicineA, medicineB, explanation, source, version }
ActivityLog { id, caseId, actorType, action, targetId?, createdAt }
```

For the hackathon, SQLite is sufficient. Use a migration or a fresh demo database rather than silently reinterpreting the old `residents` and `notes` tables.

---

## 9. API design

```text
GET    /api/cases
GET    /api/cases/:caseId
GET    /api/cases/:caseId/documents

POST   /api/documents/ingest
GET    /api/documents/:documentId
POST   /api/documents/:documentId/confirm
DELETE /api/documents/drafts/:draftId

GET    /api/documents/:documentId/translation?language=xx
POST   /api/documents/:documentId/translate

POST   /api/cases/:caseId/reconcile
GET    /api/cases/:caseId/summary?language=xx
PATCH  /api/reconciliation-flags/:flagId

GET    /api/cases/:caseId/activity
```

### Ingest request

```text
POST /api/documents/ingest
Content-Type: multipart/form-data

file
caseId
documentType
providerAsWritten?
specialtyAsWritten?
documentDateAsWritten?
```

### Confirm request

```json
{
  "draftId": "draft-uuid",
  "documentMetadata": {},
  "confirmedClaims": {
    "medications": [],
    "instructions": [],
    "followUps": [],
    "labResults": []
  }
}
```

All case/report routes must eventually enforce care-circle membership. For the synthetic hackathon demo, make the lack of real authentication explicit instead of implying production-grade access control.

---

## 10. Synthetic demo data

Do not use real patient records, names, addresses, identifiers, photos or document scans.

Create two polished cases and an optional third:

### Case A: guaranteed Hidden Signal

Three synthetic documents:

1. GP after-visit summary
2. Cardiology note
3. Pharmacy or prescription label

Plant:

- One verified possible medicine interaction represented in the demo rule set
- One conflicting instruction, such as different timing or doses across two documents
- One follow-up date mentioned by only one clinician

Expected reveal:

> These two documents mention medicines covered by a possible-interaction rule. Do not change either medicine based on this app. Ask your doctor or pharmacist: “Are these intended to be taken together?”

### Case B: multilingual translation

- One discharge summary
- One prescription label
- No major conflict
- Preferred output language different from the source document

Expected reveal:

- Clinical document becomes a short, readable explanation.
- Medicine names, doses and dates remain unchanged.
- The user can switch between translated and original wording.

### Optional Case C: uncertainty

- Low-quality handwritten or photographed instruction
- OCR marks the dose or date as uncertain
- The review screen requires correction before confirmation

This demonstrates that the system does not silently guess.

### Demo asset requirements

- Store source files in a version-controlled `demo-assets/` directory.
- Ensure every seeded claim links to a visible source page or image.
- Precompute a fallback result for the planted reconciliation.
- Include a reset script that recreates the synthetic database.
- Never depend on venue Wi-Fi for the only successful path.

---

## 11. Security, privacy and compliance posture

For the hackathon:

- Synthetic data only
- Mock identity selection clearly labelled
- Local SQLite and local source storage
- Secrets only in `server/.env`
- No analytics
- Resettable demo database
- Activity log for uploads, confirmations, translations, reconciliations and source views

Remove the current “Data hosted in Australia” badge unless the complete request path, storage and model provider actually meet that claim. Current Mistral documentation says its API is served from EU data centres by default, so the existing badge is not defensible.

Replace it with:

> Demo data only · Source-backed · Not medical advice

Production requirements, not hackathon claims:

- Real authentication and care-circle invitations
- Consent and revocation
- Role- and relationship-based authorization
- Encryption in transit and at rest
- Region and retention policy verified for every processor
- Audit logs that include views as well as edits
- Source-file malware scanning and strict MIME validation
- Data deletion/export workflow
- Clinical safety review and incident process
- Applicable privacy and medical-device legal review for launch jurisdictions

---

## 12. Migration from the current repository

### Reusable now

| Current code | Reuse |
|---|---|
| `web/src/api/client.ts` | Multipart web upload and API client |
| `web/src/screens/specialist/UploadScreen.tsx` | Document/photo capture shell |
| `web/src/screens/specialist/ConfirmDraftScreen.tsx` | Human-in-the-loop review pattern |
| `web/src/screens/nurse/ResidentDetailScreen.tsx` | Citation parsing and reconciliation layout starting point |
| `web/src/screens/family/ResidentDetailScreen.tsx` | Plain-language summary layout starting point |
| `server/src/routes/upload.ts` | File storage and media routing |
| `server/src/lib/textExtract.ts` | Direct PDF/DOCX extraction |
| `server/src/lib/mistral.ts` | OCR, vision, structured output and summary wrapper |
| `server/src/routes/reports.ts` | Cross-document aggregation pattern |
| `server/src/db.ts` | SQLite bootstrap |

### Replace or retire

| Current concept | New concept |
|---|---|
| Resident | Care case |
| Clinical note | Source document plus structured claims |
| Specialist role | Patient/caregiver uploader |
| Nurse briefing | Care-circle reconciliation |
| Family-only summary | Preferred-language plain-language summary |
| Family-visible flag | Retire for MVP |
| Nurse/Family agents | Stretch document Q&A |
| Discipline grouping | Provider/specialty/document metadata |
| Mock encryption/Australia badge | Demo-data/not-medical-advice badge |

### Known implementation gap at the time of this plan

The current code does **not** yet implement:

- Care-circle cases
- Preferred languages
- Document classification
- Medication, instruction or lab claim tables
- OCR block/confidence persistence
- Controlled-reading-level translation
- Deterministic conflict detection
- Interaction rule provenance
- Action checklist generation from confirmed claims
- “Ask your doctor or pharmacist” output
- Source-backed synthetic Care Circle demo files

The existing nurse summary prompt can mention contradictions, but that is not the same as the structured, deterministic reconciliation required here.

---

## 13. Build order

Prioritize the guaranteed demo moment over breadth.

### Phase 1: product shell and synthetic case

- Rename product copy to Care Circle Translator.
- Replace role stacks with care-circle home and patient/caregiver framing.
- Replace resident seed data with Case A and real synthetic source files.
- Replace the misleading security badge.

Exit criterion: the app visibly describes the new product and opens a synthetic case.

### Phase 2: document and claim model

- Add fresh SQLite tables or migrations.
- Convert upload response into a stored draft with `draftId`.
- Add document metadata and strict claim schemas.
- Update confirmation UI to edit medication and instruction fields.
- Preserve source URL and OCR provenance.

Exit criterion: a photo/PDF becomes confirmed structured claims without losing the original.

### Phase 3: translation

- Add preferred-language state.
- Implement schema-constrained translation.
- Render original and plain-language wording side by side.
- Add English readability checking as a development signal.

Exit criterion: Case B produces a faithful translated explanation with unchanged medicines, doses and dates.

### Phase 4: deterministic reconciliation

- Normalize medicine names without replacing source names.
- Implement dose, frequency, timing, start/stop and follow-up comparisons.
- Add versioned demo interaction rules.
- Store flags with source claim IDs.

Exit criterion: Case A catches every planted conflict without a model call.

### Phase 5: explanation and output

- Use Mistral to explain deterministic candidates.
- Build the source-derived action checklist.
- Build the questions-to-ask list.
- Make every item open its source.

Exit criterion: the Hidden Signal reveal is understandable, traceable and contains no treatment recommendation.

### Phase 6: demo reliability

- Add fixture-based fallback responses.
- Add database reset.
- Test with Mistral enabled and disabled.
- Test all source links.
- Test narrow phone layout and large text.
- Rehearse a three-minute path.

Stretch only after these phases:

- Document Q&A
- Sharing/export
- Voice input
- Additional interaction knowledge integrations
- Real care-circle invitations

---

## 14. Test and acceptance criteria

### Safety tests

- The model never changes a medicine name, dose, unit or date.
- Conflicting claims are never merged into one instruction.
- No output tells the user to start, stop or alter medication.
- Every interaction flag came from a supplied versioned rule.
- Every checklist item maps to a confirmed source claim.
- Every flag maps to at least two claims or clearly states why one source is incomplete.
- Uncertain OCR remains visibly uncertain until corrected.

### Functional tests

- Digital PDF direct extraction
- Scanned PDF OCR fallback
- Phone photo upload
- Prescription-label vision path
- Human edit and confirmation
- Preferred-language translation
- Reconciliation after a new confirmed document
- Source citation opens the correct document
- Offline fixture fallback
- Demo reset restores the planted cases

### Accessibility tests

- Minimum 18px body text option
- Large touch targets
- High contrast
- No meaning conveyed by colour alone
- Plain labels instead of clinical jargon
- Screen-reader labels on upload, language and source controls
- Layout usable at phone width and 200% browser zoom

### Demo success criteria

- Complete in under three minutes.
- The planted interaction/conflict is always caught.
- Judges can see why no single document revealed the combined signal.
- Every important output is traceable to a source.
- The safety boundary is visible before the result.
- No real patient information is used.

---

## 15. Three-minute demo script

1. **Problem — 20 seconds**
   - “A patient sees several clinicians and becomes the integration layer between them.”
   - Show the synthetic pile of GP, cardiology and pharmacy paperwork.

2. **Ingest — 40 seconds**
   - Upload the photographed pharmacy label.
   - Show OCR/vision extraction and one uncertain field.
   - Correct it and confirm.

3. **Translate — 35 seconds**
   - Show the plain-language explanation.
   - Switch to the preferred language.
   - Point out that medicine names and doses are unchanged and source-backed.

4. **Hidden Signal — 60 seconds**
   - Open reconciliation.
   - Reveal the planted possible interaction and conflicting instruction.
   - Open both sources.
   - Read the generated question for the pharmacist.

5. **Guardrail — 15 seconds**
   - Point to “Do not change medicines; confirm with a doctor or pharmacist.”
   - Explain that deterministic rules find candidates and Mistral explains them.

6. **Close — 10 seconds**
   - “Care Circle Translator does not replace the care team. It helps the patient carry the right questions between them.”
