import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from './fixtures';

const API_BASE_URL = 'http://127.0.0.1:4100';
const RESIDENT_ID = 'resident-c-follow-up';

const OBSERVATIONS = [
  {
    actorId: 'specialist-rn-demo',
    discipline: 'registered_nurse',
    category: 'symptoms_general',
    text: 'RN recorded ankle swelling after breakfast.',
  },
  {
    actorId: 'specialist-gp-demo',
    discipline: 'general_practice',
    category: 'appointments_referrals',
    text: 'GP review logged for 8 August 2026.',
  },
  {
    actorId: 'specialist-dietitian-demo',
    discipline: 'dietetics',
    category: 'nutrition_weight',
    text: 'Dietitian recorded weight as 71.2 kg.',
  },
  {
    actorId: 'specialist-physio-demo',
    discipline: 'physiotherapy',
    category: 'mobility_falls',
    text: 'Physio recorded a 25 m walk with the usual frame.',
  },
] as const;

async function confirmTypedObservation(
  request: APIRequestContext,
  observation: (typeof OBSERVATIONS)[number]
) {
  const headers = { 'X-Demo-Actor-Id': observation.actorId };
  const ingested = await request.post(`${API_BASE_URL}/api/captures/ingest`, {
    headers,
    multipart: {
      residentId: RESIDENT_ID,
      captureKind: 'typed',
      captureContext: 'typed_observation',
      typedText: observation.text,
      documentType: 'other',
      providerAsWritten: 'Banksia facility',
      specialtyAsWritten: '',
      documentDateAsWritten: '31 July 2026',
    },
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
          (claim: Record<string, unknown>) => ({
            ...claim,
            category: observation.category,
            observedDateAsWritten: '31 July 2026',
          })
        ),
        resolvedUncertainties: [],
      },
    }
  );
  expect(confirmed.status()).toBe(201);
}

async function openAsCoordinator(page: Page) {
  await page.goto('/');
  await page.getByTestId('mode-specialist').click();
  await page.getByTestId('discipline-coordinator').click();
  await page.getByRole('button', { name: 'View assigned residents' }).click();
  await page.getByTestId(`resident-card-${RESIDENT_ID}`).click();
}

test('organises the confirmed resident timeline by RN, GP, dietitian and physio', async ({
  page,
  request,
}) => {
  for (const observation of OBSERVATIONS) {
    await confirmTypedObservation(request, observation);
  }

  await openAsCoordinator(page);
  await expect(page.getByRole('heading', { name: 'George Patel' })).toBeVisible();
  await expect(page.getByText('Resident case file')).toBeVisible();

  for (const observation of OBSERVATIONS) {
    await page.getByTestId(`case-file-filter-${observation.discipline}`).click();
    await expect(page.getByText(observation.text, { exact: true })).toBeVisible();
    for (const hidden of OBSERVATIONS.filter(
      (candidate) => candidate.discipline !== observation.discipline
    )) {
      await expect(page.getByText(hidden.text, { exact: true })).toHaveCount(0);
    }
  }

  await page.getByTestId('case-file-filter-all').click();
  const caseFileResponse = await request.get(
    `${API_BASE_URL}/api/residents/${RESIDENT_ID}/case-file`,
    { headers: { 'X-Demo-Actor-Id': 'specialist-coordinator-demo' } }
  );
  expect(caseFileResponse.ok()).toBeTruthy();
  const { caseFile } = await caseFileResponse.json();
  const dietitianEntry = caseFile.entries.find(
    (entry: { originalWording: string }) =>
      entry.originalWording === OBSERVATIONS[2].text
  );
  await page.getByTestId(`case-file-entry-${dietitianEntry.id}`).click();
  await expect(page.getByRole('heading', { name: 'typed-observation.txt' })).toBeVisible();
  const translation = page.getByTestId('translation-en');
  await expect(translation.getByText(OBSERVATIONS[2].text, { exact: true })).toBeVisible();
  await expect(translation.getByText(/Source claim/)).toBeVisible();
});
