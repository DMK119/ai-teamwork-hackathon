import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import type {
  ClaimSet,
  Confidence,
  Provenance,
  ObservationClaim,
  TranscriptSegment,
  UncertainSpan,
} from '../contracts';

export const FIXTURE_DIRECTORY = path.resolve(__dirname, '../../fixtures');

export interface FixtureExtraction {
  rawText: string;
  extractionConfidence: Confidence;
  provenance: Provenance[];
  uncertainSpans: UncertainSpan[];
  claims: ClaimSet;
  observations?: ObservationClaim[];
  transcriptSegments?: TranscriptSegment[];
}

interface FixtureDefinition {
  filename: string;
  createExtraction: (draftId: string) => FixtureExtraction;
}

function block(
  blockId: string,
  text: string,
  confidence: number,
  boundingBox: Provenance['boundingBox'] = null
): Provenance {
  return {
    page: 0,
    blockId,
    text,
    confidence,
    boundingBox,
  };
}

const FIXTURES: readonly FixtureDefinition[] = [
  {
    filename: 'clean-after-visit.pdf',
    createExtraction: (draftId) => ({
      rawText:
        'Synthetic After-Visit Summary\nRiverside Family Practice\nDate: 1 July 2026\nApixaban 5 mg — take one tablet twice daily.\nBlood test due 15 July 2026.',
      extractionConfidence: 'high',
      provenance: [
        block('pdf-page-1', 'Apixaban 5 mg — take one tablet twice daily.', 1),
        block('pdf-follow-up', 'Blood test due 15 July 2026.', 1),
      ],
      uncertainSpans: [],
      claims: {
        medications: [
          {
            id: `${draftId}-med-1`,
            nameAsWritten: 'Apixaban',
            normalizedName: 'apixaban',
            doseAsWritten: '5 mg',
            routeAsWritten: 'oral',
            frequencyAsWritten: 'twice daily',
            timingAsWritten: null,
            foodInstructionAsWritten: null,
            status: 'continue',
            indicationAsWritten: null,
            prescriberAsWritten: 'Riverside Family Practice',
            confidence: 'high',
            sourcePage: 0,
            sourceBlockIds: ['pdf-page-1'],
          },
        ],
        instructions: [
          {
            id: `${draftId}-instruction-1`,
            instructionAsWritten: 'Blood test due 15 July 2026.',
            category: 'test',
            state: 'planned',
            dueDateAsWritten: '15 July 2026',
            dueDateIso: '2026-07-15',
            responsiblePartyAsWritten: null,
            confidence: 'high',
            sourcePage: 0,
            sourceBlockIds: ['pdf-follow-up'],
          },
        ],
        labResults: [],
      },
    }),
  },
  {
    filename: 'clean-discharge.docx',
    createExtraction: (draftId) => ({
      rawText:
        'Synthetic Discharge Summary\nHarbour Hospital\nDate: 18 June 2026\nMetformin 500 mg with breakfast.\nBook a GP appointment by 25 June 2026.',
      extractionConfidence: 'high',
      provenance: [
        block('docx-body-1', 'Metformin 500 mg with breakfast.', 1),
        block('docx-body-2', 'Book a GP appointment by 25 June 2026.', 1),
      ],
      uncertainSpans: [],
      claims: {
        medications: [
          {
            id: `${draftId}-med-1`,
            nameAsWritten: 'Metformin',
            normalizedName: 'metformin',
            doseAsWritten: '500 mg',
            routeAsWritten: 'oral',
            frequencyAsWritten: 'once daily',
            timingAsWritten: 'breakfast',
            foodInstructionAsWritten: 'with breakfast',
            status: 'continue',
            indicationAsWritten: null,
            prescriberAsWritten: 'Harbour Hospital',
            confidence: 'high',
            sourcePage: 0,
            sourceBlockIds: ['docx-body-1'],
          },
        ],
        instructions: [
          {
            id: `${draftId}-instruction-1`,
            instructionAsWritten: 'Book a GP appointment by 25 June 2026.',
            category: 'appointment',
            state: 'planned',
            dueDateAsWritten: '25 June 2026',
            dueDateIso: '2026-06-25',
            responsiblePartyAsWritten: 'Patient or caregiver',
            confidence: 'high',
            sourcePage: 0,
            sourceBlockIds: ['docx-body-2'],
          },
        ],
        labResults: [],
      },
    }),
  },
  {
    filename: 'clean-pharmacy-label.png',
    createExtraction: (draftId) => ({
      rawText:
        'SYNTHETIC PHARMACY LABEL\nAtorvastatin 20 mg\nTake ONE tablet at night\nDemo Pharmacy',
      extractionConfidence: 'high',
      provenance: [
        block(
          'png-label-main',
          'Atorvastatin 20 mg\nTake ONE tablet at night',
          0.98,
          { x: 66, y: 105, width: 668, height: 194 }
        ),
      ],
      uncertainSpans: [],
      claims: {
        medications: [
          {
            id: `${draftId}-med-1`,
            nameAsWritten: 'Atorvastatin',
            normalizedName: 'atorvastatin',
            doseAsWritten: '20 mg',
            routeAsWritten: 'oral',
            frequencyAsWritten: 'once daily',
            timingAsWritten: 'at night',
            foodInstructionAsWritten: null,
            status: 'continue',
            indicationAsWritten: null,
            prescriberAsWritten: 'Demo Pharmacy',
            confidence: 'high',
            sourcePage: 0,
            sourceBlockIds: ['png-label-main'],
          },
        ],
        instructions: [],
        labResults: [],
      },
    }),
  },
  {
    filename: 'case-a-apixaban-5-label.png',
    createExtraction: (draftId) => ({
      rawText:
        'SYNTHETIC MEDICATION RECORD\nApixaban 5 mg\nTake ONE tablet twice daily\nGP record',
      extractionConfidence: 'high',
      provenance: [
        block(
          'case-a-apixaban-5',
          'Apixaban 5 mg\nTake ONE tablet twice daily',
          0.99
        ),
      ],
      uncertainSpans: [],
      claims: {
        medications: [
          {
            id: `${draftId}-med-1`,
            nameAsWritten: 'Apixaban',
            normalizedName: 'apixaban',
            doseAsWritten: '5 mg',
            routeAsWritten: 'oral',
            frequencyAsWritten: 'twice daily',
            timingAsWritten: null,
            foodInstructionAsWritten: null,
            status: 'continue',
            indicationAsWritten: null,
            prescriberAsWritten: 'GP',
            confidence: 'high',
            sourcePage: 0,
            sourceBlockIds: ['case-a-apixaban-5'],
          },
        ],
        instructions: [],
        labResults: [],
      },
    }),
  },
  {
    filename: 'case-a-apixaban-2-5-label.png',
    createExtraction: (draftId) => ({
      rawText:
        'SYNTHETIC MEDICATION RECORD\nApixaban 2.5 mg\nTake ONE tablet twice daily\nPharmacy record',
      extractionConfidence: 'high',
      provenance: [
        block(
          'case-a-apixaban-2-5',
          'Apixaban 2.5 mg\nTake ONE tablet twice daily',
          0.99
        ),
      ],
      uncertainSpans: [],
      claims: {
        medications: [
          {
            id: `${draftId}-med-1`,
            nameAsWritten: 'Apixaban',
            normalizedName: 'apixaban',
            doseAsWritten: '2.5 mg',
            routeAsWritten: 'oral',
            frequencyAsWritten: 'twice daily',
            timingAsWritten: null,
            foodInstructionAsWritten: null,
            status: 'continue',
            indicationAsWritten: null,
            prescriberAsWritten: 'Pharmacy',
            confidence: 'high',
            sourcePage: 0,
            sourceBlockIds: ['case-a-apixaban-2-5'],
          },
        ],
        instructions: [],
        labResults: [],
      },
    }),
  },
  {
    filename: 'case-a-ibuprofen-label.png',
    createExtraction: (draftId) => ({
      rawText:
        'SYNTHETIC MEDICATION RECORD\nIbuprofen 200 mg\nRecorded as needed\nGP record',
      extractionConfidence: 'high',
      provenance: [
        block('case-a-ibuprofen', 'Ibuprofen 200 mg\nRecorded as needed', 0.99),
      ],
      uncertainSpans: [],
      claims: {
        medications: [
          {
            id: `${draftId}-med-1`,
            nameAsWritten: 'Ibuprofen',
            normalizedName: 'ibuprofen',
            doseAsWritten: '200 mg',
            routeAsWritten: 'oral',
            frequencyAsWritten: 'as needed',
            timingAsWritten: null,
            foodInstructionAsWritten: null,
            status: 'continue',
            indicationAsWritten: null,
            prescriberAsWritten: 'GP',
            confidence: 'high',
            sourcePage: 0,
            sourceBlockIds: ['case-a-ibuprofen'],
          },
        ],
        instructions: [],
        labResults: [],
      },
    }),
  },
  {
    filename: 'uncertain-metoprolol-label.jpg',
    createExtraction: (draftId) => ({
      rawText:
        'SYNTHETIC LOW-QUALITY LABEL\nMetoprolol 2? mg\nTake ONE tablet each morning\nDose digit is unclear in the source image.',
      extractionConfidence: 'uncertain',
      provenance: [
        block(
          'jpg-label-name',
          'Metoprolol 2? mg',
          0.52,
          { x: 86, y: 110, width: 612, height: 96 }
        ),
        block(
          'jpg-label-instruction',
          'Take ONE tablet each morning',
          0.88,
          { x: 88, y: 224, width: 610, height: 74 }
        ),
      ],
      uncertainSpans: [
        {
          fieldPath: 'medications.0.doseAsWritten',
          textAsRead: '2? mg',
          reason: 'The second dose digit has low OCR confidence. Check the source and type the full dose.',
          sourcePage: 0,
          sourceBlockIds: ['jpg-label-name'],
          resolved: false,
        },
      ],
      claims: {
        medications: [
          {
            id: `${draftId}-med-1`,
            nameAsWritten: 'Metoprolol',
            normalizedName: 'metoprolol',
            doseAsWritten: '2? mg',
            routeAsWritten: 'oral',
            frequencyAsWritten: 'once daily',
            timingAsWritten: 'each morning',
            foodInstructionAsWritten: null,
            status: 'continue',
            indicationAsWritten: null,
            prescriberAsWritten: 'Demo Pharmacy',
            confidence: 'uncertain',
            sourcePage: 0,
            sourceBlockIds: ['jpg-label-name', 'jpg-label-instruction'],
          },
        ],
        instructions: [],
        labResults: [],
      },
    }),
  },
  {
    filename: 'handwritten-rounds-note.png',
    createExtraction: (draftId) => ({
      rawText:
        '31 July, 9:20 am\nWalked to dining room with frame.\nLeft knee sore after physio.\nRN to mention at afternoon handover.',
      extractionConfidence: 'high',
      provenance: [
        block(
          'handwriting-observation-1',
          'Walked to dining room with frame.',
          0.96,
          { x: 52, y: 170, width: 730, height: 60 }
        ),
        block(
          'handwriting-observation-2',
          'Left knee sore after physio.',
          0.94,
          { x: 52, y: 245, width: 650, height: 60 }
        ),
        block(
          'handwriting-follow-up',
          'RN to mention at afternoon handover.',
          0.95,
          { x: 52, y: 320, width: 760, height: 60 }
        ),
      ],
      uncertainSpans: [],
      claims: { medications: [], instructions: [], labResults: [] },
      observations: [
        {
          id: `${draftId}-observation-1`,
          category: 'mobility_falls',
          textAsWritten: 'Walked to dining room with frame.',
          valueAsWritten: null,
          unitAsWritten: null,
          observedDateAsWritten: '31 July, 9:20 am',
          confidence: 'high',
          sourcePage: 0,
          sourceBlockIds: ['handwriting-observation-1'],
        },
        {
          id: `${draftId}-observation-2`,
          category: 'symptoms_general',
          textAsWritten: 'Left knee sore after physio.',
          valueAsWritten: null,
          unitAsWritten: null,
          observedDateAsWritten: '31 July, 9:20 am',
          confidence: 'high',
          sourcePage: 0,
          sourceBlockIds: ['handwriting-observation-2'],
        },
        {
          id: `${draftId}-observation-3`,
          category: 'care_instruction',
          textAsWritten: 'RN to mention at afternoon handover.',
          valueAsWritten: null,
          unitAsWritten: null,
          observedDateAsWritten: '31 July, 9:20 am',
          confidence: 'high',
          sourcePage: 0,
          sourceBlockIds: ['handwriting-follow-up'],
        },
      ],
      transcriptSegments: [],
    }),
  },
  {
    filename: 'uncertain-hydration-memo.wav',
    createExtraction: (draftId) => ({
      rawText: 'Resident ate half lunch and drank 20? mL water.',
      extractionConfidence: 'uncertain',
      provenance: [
        block(
          'transcript-segment-1',
          'Resident ate half lunch and drank 20? mL water.',
          0.54
        ),
      ],
      uncertainSpans: [
        {
          fieldPath: 'rawText',
          textAsRead: 'Resident ate half lunch and drank 20? mL water.',
          reason: 'One spoken quantity has low transcription confidence. Listen and correct it.',
          sourcePage: null,
          sourceBlockIds: ['transcript-segment-1'],
          resolved: false,
        },
      ],
      claims: { medications: [], instructions: [], labResults: [] },
      observations: [
        {
          id: `${draftId}-observation-1`,
          category: 'nutrition_weight',
          textAsWritten: 'Resident ate half lunch and drank 20? mL water.',
          valueAsWritten: '20?',
          unitAsWritten: 'mL',
          observedDateAsWritten: null,
          confidence: 'uncertain',
          sourcePage: null,
          sourceBlockIds: ['transcript-segment-1'],
        },
      ],
      transcriptSegments: [
        {
          id: 'transcript-segment-1',
          startSeconds: 0,
          endSeconds: 1,
          text: 'Resident ate half lunch and drank 20? mL water.',
          confidence: 0.54,
        },
      ],
    }),
  },
] as const;

let fixtureHashIndex: Map<string, FixtureDefinition> | undefined;

function buildFixtureHashIndex(): Map<string, FixtureDefinition> {
  const index = new Map<string, FixtureDefinition>();
  for (const fixture of FIXTURES) {
    const fixturePath = path.join(FIXTURE_DIRECTORY, fixture.filename);
    if (!fs.existsSync(fixturePath)) {
      continue;
    }
    const hash = crypto.createHash('sha256').update(fs.readFileSync(fixturePath)).digest('hex');
    index.set(hash, fixture);
  }
  return index;
}

export function findFixtureDocument(buffer: Buffer, draftId: string): FixtureExtraction | null {
  fixtureHashIndex ??= buildFixtureHashIndex();
  const hash = crypto.createHash('sha256').update(buffer).digest('hex');
  const fixture = fixtureHashIndex.get(hash);
  return fixture ? fixture.createExtraction(draftId) : null;
}

export function fixturePath(filename: string): string {
  return path.join(FIXTURE_DIRECTORY, filename);
}
