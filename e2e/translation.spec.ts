import fs from 'node:fs';
import path from 'node:path';
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from './fixtures';

const fixtureDirectory = path.resolve(__dirname, '../server/fixtures');

async function confirmFixture(
  request: APIRequestContext,
  options: {
    filename: string;
    mimeType: string;
    documentType: 'discharge_summary' | 'prescription_label';
    provider: string;
    date: string;
  }
) {
  const headers = { 'X-Demo-Actor-Id': 'caregiver-demo' };
  const existingResponse = await request.get(
    'http://127.0.0.1:4100/api/residents/resident-b-translation/documents',
    { headers }
  );
  expect(existingResponse.ok()).toBeTruthy();
  const existingDocuments = (await existingResponse.json()).documents as Array<{
    id: string;
    originalFilename: string;
  }>;
  const existing = existingDocuments.find(
    (document) => document.originalFilename === options.filename
  );
  if (existing) {
    return existing;
  }
  const ingested = await request.post('http://127.0.0.1:4100/api/documents/ingest', {
    headers,
    multipart: {
      residentId: 'resident-b-translation',
      documentType: options.documentType,
      providerAsWritten: options.provider,
      specialtyAsWritten: 'General medicine',
      documentDateAsWritten: options.date,
      file: {
        name: options.filename,
        mimeType: options.mimeType,
        buffer: fs.readFileSync(path.join(fixtureDirectory, options.filename)),
      },
    },
  });
  expect(ingested.ok()).toBeTruthy();
  const { draft } = await ingested.json();
  const confirmed = await request.post(
    `http://127.0.0.1:4100/api/documents/drafts/${draft.id}/confirm`,
    {
      headers,
      data: {
        metadata: {
          documentType: draft.documentType,
          providerAsWritten: draft.providerAsWritten,
          specialtyAsWritten: draft.specialtyAsWritten,
          documentDateAsWritten: draft.documentDateAsWritten,
        },
        claims: draft.proposedClaims,
        resolvedUncertainties: [],
      },
    }
  );
  expect(confirmed.ok()).toBeTruthy();
  return (await confirmed.json()).document;
}

test('Wei Li’s record switches each confirmed source between Simplified Chinese and English', async ({
  page,
  request,
}) => {
  const documents = [
    await confirmFixture(request, {
      filename: 'clean-discharge.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      documentType: 'discharge_summary',
      provider: 'Harbour Hospital',
      date: '18 June 2026',
    }),
    await confirmFixture(request, {
      filename: 'clean-pharmacy-label.png',
      mimeType: 'image/png',
      documentType: 'prescription_label',
      provider: 'Demo Pharmacy',
      date: '20 June 2026',
    }),
  ];

  await page.goto('/');
  await page.getByTestId('mode-caregiver').click();
  await page.getByTestId('language-zh-CN').click();
  await page.getByRole('button', { name: 'View people I support' }).click();
  await page.getByTestId('resident-card-resident-b-translation').click();
  await expect(page.getByText('2', { exact: true }).first()).toBeVisible();

  const expectedMedicines = [
    ['clean-discharge.docx', 'Metformin', '500 mg'],
    ['clean-pharmacy-label.png', 'Atorvastatin', '20 mg'],
  ] as const;

  for (const [filename, medicine, dose] of expectedMedicines) {
    await page.getByRole('button', { name: new RegExp(`Open ${filename}`) }).click();
    await expect(page.getByRole('heading', { name: filename })).toBeVisible();
    await expect(page.getByTestId('translation-zh-CN')).toBeVisible();
    await expect(page.getByText(new RegExp(`这份记录列出 ${medicine}`))).toBeVisible();
    await expect(page.getByText(medicine, { exact: true })).toBeVisible();
    await expect(page.getByText(dose, { exact: true })).toBeVisible();

    const languagePicker = page.getByTestId('document-language-picker');
    await languagePicker.getByTestId('language-en').click();
    await expect(page.getByTestId('translation-en')).toBeVisible();
    await expect(page.getByText(/This summary explains the medicine information/)).toBeVisible();
    await expect(page.getByText(`English readability grade`, { exact: false })).toBeVisible();
    await expect(page.getByText(medicine, { exact: true })).toBeVisible();
    await expect(page.getByText(dose, { exact: true })).toBeVisible();

    await languagePicker.getByTestId('language-zh-CN').click();
    await expect(page.getByTestId('translation-zh-CN')).toBeVisible();
    await page.getByRole('button', { name: 'Back to resident' }).click();
  }

  const cached = await request.post(
    `http://127.0.0.1:4100/api/documents/${documents[0].id}/translate`,
    {
      headers: { 'X-Demo-Actor-Id': 'caregiver-demo' },
      data: { language: 'zh-CN' },
    }
  );
  expect(cached.ok()).toBeTruthy();
  expect((await cached.json()).translation.cached).toBe(true);
});
