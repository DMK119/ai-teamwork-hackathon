import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const fixture = (filename: string) => path.resolve(__dirname, '../server/fixtures', filename);

function captureBrowserErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

async function openResident(page: Page, residentId: string) {
  await page.goto('/');
  await page.getByTestId('mode-specialist').click();
  await page.getByRole('button', { name: 'View assigned residents' }).click();
  await page.getByTestId(`resident-card-${residentId}`).click();
}

test('uploads, reviews and confirms a clean source document', async ({ page }) => {
  const browserErrors = captureBrowserErrors(page);
  await openResident(page, 'resident-a-medication');
  await page.getByRole('button', { name: 'Add a document' }).click();
  await expect(page.getByRole('heading', { name: 'Upload a care document' })).toBeVisible();

  await page.getByLabel('Provider or clinic').fill('Riverside Family Practice');
  await page.getByLabel('Specialty').fill('General practice');
  await page.getByLabel('Document date as written').fill('1 July 2026');
  await page.getByTestId('source-file').setInputFiles(fixture('clean-after-visit.pdf'));
  await page.getByRole('button', { name: 'Upload and review' }).click();

  await expect(page.getByRole('heading', { name: 'Check the source before confirming' })).toBeVisible();
  await expect(page.getByText('Apixaban 5 mg', { exact: false }).first()).toBeVisible();
  await expect(page.getByLabel('Medicine name as written')).toHaveValue('Apixaban');
  await expect(page.getByLabel('Dose as written')).toHaveValue('5 mg');
  await page.getByRole('button', { name: 'Confirm document' }).click();

  await expect(page.getByRole('heading', { name: 'Margaret Lewis' })).toBeVisible();
  await expect(page.getByText('1', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('clean-after-visit.pdf')).toBeVisible();
  await expect(page.getByText('CONFIRMED', { exact: true })).toBeVisible();
  expect(browserErrors).toEqual([]);
});

test('locks the low-quality OCR draft until the uncertain dose is corrected', async ({ page, request }) => {
  const browserErrors = captureBrowserErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openResident(page, 'resident-d-uncertainty');
  await page.getByRole('button', { name: 'Add a document' }).click();
  await page.getByTestId('document-type').selectOption('prescription_label');
  await page.getByLabel('Provider or clinic').fill('Demo Pharmacy');
  await page.getByLabel('Document date as written').fill('30 July 2026');
  await page.getByTestId('source-file').setInputFiles(fixture('uncertain-metoprolol-label.jpg'));
  await page.getByRole('button', { name: 'Upload and review' }).click();

  await expect(page.getByText('Check 1 unclear field')).toBeVisible();
  await expect(page.getByLabel('Source preview for uncertain-metoprolol-label.jpg')).toBeVisible();
  await expect(page.getByTestId('medication-0-dose')).toHaveValue('2? mg');
  await expect(page.getByTestId('confirm-document')).toBeDisabled();
  await expect(page.getByTestId('uncertainty-status')).toContainText('stays locked');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    )
  ).toBe(false);

  await page.getByTestId('medication-0-dose').fill('25 mg');
  await expect(page.getByTestId('uncertainty-status')).toContainText('corrected');
  await expect(page.getByTestId('confirm-document')).toBeEnabled();
  await page.getByTestId('confirm-document').click();

  await expect(page.getByRole('heading', { name: 'Evelyn Hart' })).toBeVisible();
  await expect(page.getByText('uncertain-metoprolol-label.jpg')).toBeVisible();

  const documents = await request.get(
    'http://127.0.0.1:4100/api/residents/resident-d-uncertainty/documents',
    { headers: { 'X-Demo-Actor-Id': 'specialist-rn-demo' } }
  );
  expect(documents.ok()).toBeTruthy();
  const body = await documents.json();
  expect(body.documents).toHaveLength(1);
  expect(body.documents[0].claims.medications[0]).toMatchObject({
    nameAsWritten: 'Metoprolol',
    doseAsWritten: '25 mg',
  });
  expect(browserErrors).toEqual([]);
});
