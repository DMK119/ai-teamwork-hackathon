import fs from 'node:fs';
import path from 'node:path';
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from './fixtures';

const API_BASE_URL = 'http://127.0.0.1:4100';
const fixturePath = (filename: string) =>
  path.resolve(__dirname, '../server/fixtures', filename);

async function confirmSource(
  request: APIRequestContext,
  options: {
    residentId: string;
    actorId: string;
    filename?: string;
    text?: string;
    date: string;
    category?: 'nutrition_weight' | 'symptoms_general';
  }
) {
  const headers = { 'X-Demo-Actor-Id': options.actorId };
  const multipart: Record<string, string | { name: string; mimeType: string; buffer: Buffer }> = {
    residentId: options.residentId,
    captureKind: options.filename ? 'photo' : 'typed',
    captureContext: options.filename ? 'medication_chart' : 'typed_observation',
    documentType: options.filename ? 'prescription_label' : 'other',
    providerAsWritten: 'Synthetic care team',
    specialtyAsWritten: '',
    documentDateAsWritten: options.date,
  };
  if (options.filename) {
    multipart.file = {
      name: options.filename,
      mimeType: 'image/png',
      buffer: fs.readFileSync(fixturePath(options.filename)),
    };
  } else {
    multipart.typedText = options.text!;
  }
  const ingested = await request.post(`${API_BASE_URL}/api/captures/ingest`, {
    headers,
    multipart,
  });
  expect(ingested.status()).toBe(201);
  const { draft } = await ingested.json();
  const confirmed = await request.post(
    `${API_BASE_URL}/api/captures/drafts/${draft.id}/confirm`,
    {
      headers,
      data: {
        correctedRawText: draft.rawText,
        metadata: {
          documentType: draft.documentType,
          providerAsWritten: draft.providerAsWritten,
          specialtyAsWritten: draft.specialtyAsWritten,
          documentDateAsWritten: draft.documentDateAsWritten,
        },
        claims: draft.proposedClaims,
        observations: draft.proposedObservations.map(
          (observation: Record<string, unknown>) => ({
            ...observation,
            category: options.category ?? observation.category,
          })
        ),
        resolvedUncertainties: [],
      },
    }
  );
  expect(confirmed.status()).toBe(201);
}

async function ensureCaseSources(
  request: APIRequestContext,
  residentId: 'resident-a-medication' | 'resident-c-follow-up'
) {
  const documentsResponse = await request.get(
    `${API_BASE_URL}/api/residents/${residentId}/documents`,
    { headers: { 'X-Demo-Actor-Id': 'specialist-coordinator-demo' } }
  );
  const { documents } = await documentsResponse.json();
  if (documents.length === 0 && residentId === 'resident-a-medication') {
    for (const source of [
      ['specialist-gp-demo', 'case-a-apixaban-5-label.png', '1 July 2026'],
      ['specialist-pharmacist-demo', 'case-a-apixaban-2-5-label.png', '5 July 2026'],
      ['specialist-gp-demo', 'case-a-ibuprofen-label.png', '10 July 2026'],
    ] as const) {
      await confirmSource(request, {
        residentId,
        actorId: source[0],
        filename: source[1],
        date: source[2],
      });
    }
  }
  if (documents.length === 0 && residentId === 'resident-c-follow-up') {
    await confirmSource(request, {
      residentId,
      actorId: 'specialist-dietitian-demo',
      text: 'Unplanned weight loss of 3.2 kg since the last care conference.',
      date: '1 July 2026',
      category: 'nutrition_weight',
    });
    await confirmSource(request, {
      residentId,
      actorId: 'specialist-rn-demo',
      text: 'Resident joined the morning activity group.',
      date: '20 July 2026',
      category: 'symptoms_general',
    });
  }
  const summaryResponse = await request.get(
    `${API_BASE_URL}/api/residents/${residentId}/summary`,
    { headers: { 'X-Demo-Actor-Id': 'specialist-coordinator-demo' } }
  );
  const { summary } = await summaryResponse.json();
  if (summary.reconciliationStatus !== 'complete') {
    const reconciled = await request.post(
      `${API_BASE_URL}/api/residents/${residentId}/reconcile`,
      { headers: { 'X-Demo-Actor-Id': 'specialist-coordinator-demo' } }
    );
    expect(reconciled.status()).toBe(201);
  }
}

async function openResident(page: Page, residentId: string) {
  await page.goto('/');
  await page.getByTestId('mode-specialist').click();
  await page.getByTestId('discipline-coordinator').click();
  await page.getByRole('button', { name: 'View assigned residents' }).click();
  await page.getByTestId(`resident-card-${residentId}`).click();
}

for (const [residentId, residentName] of [
  ['resident-a-medication', 'Margaret Lewis'],
  ['resident-c-follow-up', 'George Patel'],
] as const) {
  test(`generates and opens a stable cited briefing pack for ${residentName}`, async ({
    page,
    request,
  }) => {
    await ensureCaseSources(request, residentId);
    await openResident(page, residentId);
    await page.getByTestId('generate-briefing-pack').click();
    await expect(
      page.getByText('SAVED PRE-CONFERENCE SNAPSHOT')
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: residentName })).toBeVisible();
    await expect(page.getByTestId('briefing-ai-summary')).toBeVisible();
    await expect(page.getByText('AI REPORT SUMMARY')).toBeVisible();
    await expect(page.getByText('What looks positive')).toBeVisible();
    await expect(page.getByText('Concerns and items needing attention')).toBeVisible();
    await expect(page.getByText('Recent Confirmed Changes')).toBeVisible();
    await expect(page.getByText('Summary by Discipline')).toBeVisible();
    await expect(page.getByText('Questions Requiring Team Confirmation')).toBeVisible();
    await expect(page.getByText('Source Appendix')).toBeVisible();
    await expect(page.getByText(/Capture (?:[a-f0-9]{8}|demo-)/).first()).toBeVisible();

    const packsResponse = await request.get(
      `${API_BASE_URL}/api/residents/${residentId}/briefing-packs`,
      { headers: { 'X-Demo-Actor-Id': 'specialist-coordinator-demo' } }
    );
    expect(packsResponse.ok()).toBeTruthy();
    const { briefingPacks } = await packsResponse.json();
    const pdf = await request.get(
      `${API_BASE_URL}${briefingPacks[0].pdfUrl}`,
      { headers: { 'X-Demo-Actor-Id': 'specialist-coordinator-demo' } }
    );
    expect(pdf.ok()).toBeTruthy();
    expect(pdf.headers()['content-type']).toContain('application/pdf');
    expect((await pdf.body()).subarray(0, 4).toString('ascii')).toBe('%PDF');
  });
}
