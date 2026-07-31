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
  await page.getByRole('button', { name: 'Capture observation' }).click();
  await expect(page.getByRole('heading', { name: 'Capture an observation' })).toBeVisible();
  await page.getByTestId('capture-kind-document').click();

  await page.getByLabel('Service or provider').fill('Riverside Family Practice');
  await page.getByLabel('Date as written').fill('1 July 2026');
  await page.getByTestId('capture-file').setInputFiles(fixture('clean-after-visit.pdf'));
  await page.getByRole('button', { name: 'Process and review' }).click();

  await expect(page.getByRole('heading', { name: 'Check this capture before confirming' })).toBeVisible();
  await expect(page.getByText('Apixaban 5 mg', { exact: false }).first()).toBeVisible();
  await expect(page.getByLabel('Medicine name as written')).toHaveValue('Apixaban');
  await expect(page.getByLabel('Dose as written')).toHaveValue('5 mg');
  await page.getByRole('button', { name: 'Confirm capture' }).click();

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
  await page.getByRole('button', { name: 'Capture observation' }).click();
  await page.getByTestId('capture-context-medication_chart').click();
  await page.getByLabel('Service or provider').fill('Demo Pharmacy');
  await page.getByLabel('Date as written').fill('30 July 2026');
  await page.getByTestId('capture-file').setInputFiles(fixture('uncertain-metoprolol-label.jpg'));
  await page.getByRole('button', { name: 'Process and review' }).click();

  await expect(page.getByText('Check 1 unclear field')).toBeVisible();
  await expect(page.getByLabel('Source preview for uncertain-metoprolol-label.jpg')).toBeVisible();
  await expect(page.getByTestId('medication-0-dose')).toHaveValue('2? mg');
  await expect(page.getByTestId('confirm-capture')).toBeDisabled();
  await expect(page.getByTestId('uncertainty-status')).toContainText('stays locked');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    )
  ).toBe(false);

  await page.getByTestId('medication-0-dose').fill('25 mg');
  await expect(page.getByTestId('uncertainty-status')).toContainText('corrected');
  await expect(page.getByTestId('confirm-capture')).toBeEnabled();
  await page.getByTestId('confirm-capture').click();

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

test('captures a handwritten rounds note from the resident profile', async ({ page }) => {
  const browserErrors = captureBrowserErrors(page);
  await openResident(page, 'resident-d-uncertainty');
  await page.getByRole('button', { name: 'Capture observation' }).click();
  await page.getByTestId('capture-kind-photo').click();
  await expect(page.getByTestId('capture-file')).toHaveAttribute('capture', 'environment');
  await page.getByTestId('capture-context-handwritten_note').click();
  await page.getByLabel('Service or provider').fill('Banksia facility');
  await page.getByTestId('capture-file').setInputFiles(fixture('handwritten-rounds-note.png'));
  await page.getByTestId('process-capture').click();

  await expect(page.getByRole('heading', { name: 'Check this capture before confirming' })).toBeVisible();
  await expect(page.getByLabel('Source preview for handwritten-rounds-note.png')).toBeVisible();
  await expect(page.getByTestId('capture-raw-text')).toHaveValue(
    /Left knee sore after physio\./
  );
  await expect(page.getByTestId('confirm-capture')).toBeEnabled();
  await page.getByTestId('confirm-capture').click();

  await expect(page.getByRole('heading', { name: 'Evelyn Hart' })).toBeVisible();
  await expect(page.getByText('handwritten-rounds-note.png')).toBeVisible();
  await expect(page.getByText('registered nurse', { exact: false }).last()).toBeVisible();
  expect(browserErrors).toEqual([]);
});

test('captures a voice memo and requires transcript correction before confirmation', async ({ page }) => {
  const browserErrors = captureBrowserErrors(page);
  await openResident(page, 'resident-d-uncertainty');
  await page.getByRole('button', { name: 'Capture observation' }).click();
  await page.getByTestId('capture-kind-voice').click();
  await expect(page.getByTestId('capture-file')).toHaveAttribute('capture', 'user');
  await page.getByLabel('Service or provider').fill('Banksia facility');
  await page.getByTestId('capture-file').setInputFiles(fixture('uncertain-hydration-memo.wav'));
  await page.getByTestId('process-capture').click();

  await expect(page.getByText('Check 1 unclear field')).toBeVisible();
  await expect(page.getByLabel('Voice memo uncertain-hydration-memo.wav')).toBeVisible();
  await expect(page.getByTestId('capture-raw-text')).toHaveValue(
    'Resident ate half lunch and drank 20? mL water.'
  );
  await expect(page.getByTestId('confirm-capture')).toBeDisabled();
  await page.getByTestId('capture-raw-text').fill(
    'Resident ate half lunch and drank 200 mL water.'
  );
  await expect(page.getByTestId('uncertainty-status')).toContainText('corrected');
  await expect(page.getByTestId('confirm-capture')).toBeEnabled();
  await page.getByTestId('confirm-capture').click();

  await expect(page.getByRole('heading', { name: 'Evelyn Hart' })).toBeVisible();
  await expect(page.getByText('uncertain-hydration-memo.wav')).toBeVisible();
  expect(browserErrors).toEqual([]);
});
