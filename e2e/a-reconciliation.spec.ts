import fs from 'node:fs';
import path from 'node:path';
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from './fixtures';

const API_BASE_URL = 'http://127.0.0.1:4100';
const fixture = (filename: string) =>
  path.resolve(__dirname, '../server/fixtures', filename);

async function confirmFixture(
  request: APIRequestContext,
  options: {
    actorId: string;
    residentId: string;
    filename: string;
    date: string;
  }
) {
  const headers = { 'X-Demo-Actor-Id': options.actorId };
  const existingResponse = await request.get(
    `${API_BASE_URL}/api/residents/${options.residentId}/documents`,
    { headers }
  );
  expect(existingResponse.ok()).toBeTruthy();
  const existingDocuments = (await existingResponse.json()).documents as Array<{
    originalFilename: string;
  }>;
  if (
    existingDocuments.some(
      (document) => document.originalFilename === options.filename
    )
  ) {
    return;
  }
  const ingested = await request.post(`${API_BASE_URL}/api/captures/ingest`, {
    headers,
    multipart: {
      residentId: options.residentId,
      captureKind: 'photo',
      captureContext: 'medication_chart',
      documentType: 'prescription_label',
      providerAsWritten: 'Synthetic care team',
      specialtyAsWritten: '',
      documentDateAsWritten: options.date,
      file: {
        name: options.filename,
        mimeType: 'image/png',
        buffer: fs.readFileSync(fixture(options.filename)),
      },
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
        observations: draft.proposedObservations,
        resolvedUncertainties: [],
      },
    }
  );
  expect(confirmed.status()).toBe(201);
}

async function confirmTyped(
  request: APIRequestContext,
  options: {
    actorId: string;
    residentId: string;
    text: string;
    date: string;
    category: 'nutrition_weight' | 'symptoms_general';
  }
) {
  const headers = { 'X-Demo-Actor-Id': options.actorId };
  const existingResponse = await request.get(
    `${API_BASE_URL}/api/residents/${options.residentId}/documents`,
    { headers }
  );
  expect(existingResponse.ok()).toBeTruthy();
  const existingDocuments = (await existingResponse.json()).documents as Array<{
    rawText: string;
  }>;
  if (
    existingDocuments.some((document) => document.rawText === options.text)
  ) {
    return;
  }
  const ingested = await request.post(`${API_BASE_URL}/api/captures/ingest`, {
    headers,
    multipart: {
      residentId: options.residentId,
      captureKind: 'typed',
      captureContext: 'typed_observation',
      typedText: options.text,
      documentType: 'other',
      providerAsWritten: 'Banksia facility',
      specialtyAsWritten: '',
      documentDateAsWritten: options.date,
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
          (observation: Record<string, unknown>) => ({
            ...observation,
            category: options.category,
          })
        ),
        resolvedUncertainties: [],
      },
    }
  );
  expect(confirmed.status()).toBe(201);
}

async function openAsCoordinator(page: Page, residentId: string) {
  await page.goto('/');
  await page.getByTestId('mode-specialist').click();
  await page.getByTestId('discipline-coordinator').click();
  await page.getByRole('button', { name: 'View assigned residents' }).click();
  await page.getByTestId(`resident-card-${residentId}`).click();
}

test('Resident A exposes exactly the planted dose and interaction signals', async ({
  page,
  request,
}) => {
  for (const source of [
    {
      actorId: 'specialist-gp-demo',
      filename: 'case-a-apixaban-5-label.png',
      date: '1 July 2026',
    },
    {
      actorId: 'specialist-pharmacist-demo',
      filename: 'case-a-apixaban-2-5-label.png',
      date: '5 July 2026',
    },
    {
      actorId: 'specialist-gp-demo',
      filename: 'case-a-ibuprofen-label.png',
      date: '10 July 2026',
    },
  ]) {
    await confirmFixture(request, {
      ...source,
      residentId: 'resident-a-medication',
    });
  }

  await openAsCoordinator(page, 'resident-a-medication');
  await page.getByTestId('run-reconciliation').click();
  await expect(page.getByTestId('reconciliation-status')).toContainText('COMPARED');
  await expect(
    page.getByTestId('reconciliation-signals').locator('[data-testid^="signal-"]')
  ).toHaveCount(2);
  const interaction = page.getByTestId('signal-possible_interaction');
  const dose = page.getByTestId('signal-different_dose');
  await expect(interaction).toContainText('Possible interaction to confirm');
  await expect(interaction).toContainText('Apixaban · 5 mg');
  await expect(interaction).toContainText('Ibuprofen · 200 mg');
  await expect(interaction).toContainText('doctor or pharmacist');
  await expect(dose).toContainText('Different recorded doses');
  await expect(dose).toContainText('Apixaban · 2.5 mg');

  await interaction.getByRole('button', { name: 'Mark reviewed' }).click();
  await expect(page.getByTestId('signal-possible_interaction')).toContainText('REVIEWED');
  await expect(
    page
      .getByTestId('signal-possible_interaction')
      .getByText('Reviewed means discussed, not medically verified.')
  ).toBeVisible();
});

test('Resident C exposes the planted cross-discipline weight follow-up signal', async ({
  page,
  request,
}) => {
  await confirmTyped(request, {
    actorId: 'specialist-dietitian-demo',
    residentId: 'resident-c-follow-up',
    text: 'Unplanned weight loss of 3.2 kg since the last care conference.',
    date: '1 July 2026',
    category: 'nutrition_weight',
  });
  await confirmTyped(request, {
    actorId: 'specialist-rn-demo',
    residentId: 'resident-c-follow-up',
    text: 'Resident joined the morning activity group.',
    date: '20 July 2026',
    category: 'symptoms_general',
  });

  await openAsCoordinator(page, 'resident-c-follow-up');
  await page.getByTestId('run-reconciliation').click();
  await expect(page.getByTestId('reconciliation-status')).toContainText('COMPARED');
  await expect(
    page.getByTestId('reconciliation-signals').locator('[data-testid^="signal-"]')
  ).toHaveCount(1);
  const signal = page.getByTestId('signal-weight_loss_without_follow_up');
  await expect(signal).toContainText('Weight loss without a later RN or GP follow-up');
  await expect(signal).toContainText(
    'Unplanned weight loss of 3.2 kg since the last care conference.'
  );
  await expect(signal).toContainText('Dietitian');
  await expect(signal).toContainText('Can the RN or GP confirm');
});
