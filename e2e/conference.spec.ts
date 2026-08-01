import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from './fixtures';

const API_BASE_URL = 'http://127.0.0.1:4100';
const RESIDENT_ID = 'resident-c-follow-up';
const COORDINATOR = 'specialist-coordinator-demo';

async function ensureResidentCReady(request: APIRequestContext) {
  const headers = { 'X-Demo-Actor-Id': COORDINATOR };
  const documentsResponse = await request.get(
    `${API_BASE_URL}/api/residents/${RESIDENT_ID}/documents`,
    { headers }
  );
  expect(documentsResponse.ok()).toBeTruthy();
  const { documents } = await documentsResponse.json();
  if (documents.length === 0) {
    const ingested = await request.post(`${API_BASE_URL}/api/captures/ingest`, {
      headers: { 'X-Demo-Actor-Id': 'specialist-dietitian-demo' },
      multipart: {
        residentId: RESIDENT_ID,
        captureKind: 'typed',
        captureContext: 'typed_observation',
        typedText:
          'Unplanned weight loss of 3.2 kg since the last care conference.',
        documentType: 'other',
        providerAsWritten: 'Banksia facility',
        specialtyAsWritten: '',
        documentDateAsWritten: '1 July 2026',
      },
    });
    expect(ingested.status()).toBe(201);
    const { draft } = await ingested.json();
    const confirmed = await request.post(
      `${API_BASE_URL}/api/captures/drafts/${draft.id}/confirm`,
      {
        headers: { 'X-Demo-Actor-Id': 'specialist-dietitian-demo' },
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
              category: 'nutrition_weight',
            })
          ),
          resolvedUncertainties: [],
        },
      }
    );
    expect(confirmed.status()).toBe(201);
  }

  const summaryResponse = await request.get(
    `${API_BASE_URL}/api/residents/${RESIDENT_ID}/summary`,
    { headers }
  );
  const { summary } = await summaryResponse.json();
  if (summary.reconciliationStatus !== 'complete') {
    const reconciled = await request.post(
      `${API_BASE_URL}/api/residents/${RESIDENT_ID}/reconcile`,
      { headers }
    );
    expect(reconciled.status()).toBe(201);
  }
  const packsResponse = await request.get(
    `${API_BASE_URL}/api/residents/${RESIDENT_ID}/briefing-packs`,
    { headers }
  );
  const { briefingPacks } = await packsResponse.json();
  if (briefingPacks.length === 0) {
    const generated = await request.post(
      `${API_BASE_URL}/api/residents/${RESIDENT_ID}/briefing-packs`,
      { headers }
    );
    expect(generated.status()).toBe(201);
  }
}

async function openResidentAsCoordinator(page: Page) {
  await page.goto('/');
  await page.getByTestId('mode-specialist').click();
  await page.getByTestId('discipline-coordinator').click();
  await page.getByRole('button', { name: 'View assigned residents' }).click();
  await page.getByTestId(`resident-card-${RESIDENT_ID}`).click();
}

test('coordinator confirms conference outcomes, completes an action, and creates the next pack', async ({
  page,
  request,
}) => {
  await ensureResidentCReady(request);
  await openResidentAsCoordinator(page);

  await page
    .locator('[data-testid^="briefing-pack-"]')
    .first()
    .click();
  await page.getByTestId('start-conference-from-pack').click();
  await expect(page.getByTestId('conference-status')).toHaveText(
    'NOTES NOT YET PROCESSED'
  );
  await page.getByTestId('conference-note-kind-voice').click();
  await expect(page.getByTestId('conference-start-recording')).toBeVisible();
  await expect(page.getByTestId('conference-voice-file')).toBeVisible();
  await page.getByTestId('conference-note-kind-typed').click();

  const notes = [
    'Decision: Weight-loss follow-up was discussed with the care team.',
    'Action: Review the weight chart with the GP. | Responsible discipline: dietetics | Responsible person: Mei Wong | Due: 4 August 2026 | Due ISO: 2026-08-04',
    'Source: Weight loss without a later RN or GP follow-up',
  ].join('\n');
  await page.getByTestId('conference-typed-notes').fill(notes);
  await page.getByTestId('process-conference-notes').click();
  await expect(page.getByTestId('conference-status')).toHaveText(
    'HUMAN CONFIRMATION REQUIRED'
  );
  await expect(page.getByTestId('conference-decision-0')).toHaveValue(
    'Weight-loss follow-up was discussed with the care team.'
  );
  await expect(page.getByTestId('conference-action-0')).toHaveValue(
    'Review the weight chart with the GP.'
  );

  await page.getByTestId('confirm-conference-outcomes').click();
  await expect(page.getByTestId('conference-status')).toHaveText(
    'CONFIRMED CONFERENCE OUTCOMES'
  );
  const actionCard = page.locator(
    '[data-testid^="conference-confirmed-action-"]'
  );
  await expect(actionCard).toContainText('Review the weight chart with the GP.');
  await expect(actionCard).toContainText('4 August 2026');
  await actionCard.getByTestId('action-status-completed').click();
  await expect(actionCard).toContainText('COMPLETED');
  await expect(actionCard).toContainText('open → completed');

  await page.getByRole('button', { name: '← Back' }).click();
  await page.getByRole('button', { name: '← Back to resident' }).click();
  await page.getByTestId('generate-briefing-pack').click();
  await expect(page.getByText('Previous conference decisions')).toBeVisible();
  await expect(
    page
      .getByText('Weight-loss follow-up was discussed with the care team.')
      .last()
  ).toBeVisible();
  const unfinishedActions = page.getByTestId(
    'briefing-unfinished-actions'
  );
  await expect(unfinishedActions).toContainText(
    'Unfinished conference actions'
  );
  await expect(unfinishedActions).toContainText(
    'Review the weight chart with the GP.'
  );
  await expect(
    page.getByRole('button', { name: /Conference .* Outcome/ }).first()
  ).toBeVisible();
});
