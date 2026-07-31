import { expect, test, type Page } from '@playwright/test';

async function startWorkspace(
  page: Page,
  options: { mode: 'self' | 'caregiver'; language: 'en' | 'zh-CN' }
) {
  await page.goto('/');
  await expect(page.getByTestId('safety-banner')).toContainText('Not medical advice');

  await page.getByTestId(`mode-${options.mode}`).click();
  await page.getByTestId(`language-${options.language}`).click();
  await page.getByRole('button', { name: 'Continue to synthetic cases' }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic care cases' })).toBeVisible();
}

test('self-managed onboarding opens all four synthetic cases', async ({ page }) => {
  await startWorkspace(page, { mode: 'self', language: 'en' });
  await expect(page.getByText('Managing my care', { exact: true })).toBeVisible();
  await expect(page.getByText('4 SYNTHETIC CASES')).toBeVisible();

  const cases = [
    ['case-a-medication', 'Medication questions'],
    ['case-b-translation', 'Plain-language translation'],
    ['case-c-follow-up', 'Follow-up question'],
    ['case-d-uncertainty', 'Check an unclear scan'],
  ] as const;

  for (const [caseId, heading] of cases) {
    await page.getByTestId(`case-card-${caseId}`).click();
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    await expect(page.getByTestId('safety-banner').last()).toBeVisible();
    await page.getByRole('button', { name: 'Back to synthetic cases' }).click();
  }
});

test('caregiver onboarding keeps Simplified Chinese as the explanation language', async ({ page }) => {
  await startWorkspace(page, { mode: 'caregiver', language: 'zh-CN' });
  await expect(page.getByText('Helping someone', { exact: true })).toBeVisible();

  await page.getByTestId('case-card-case-b-translation').click();
  await expect(page.getByRole('heading', { name: 'Plain-language translation' })).toBeVisible();
  await expect(page.getByTestId('case-language-value')).toHaveText('简体中文');
  await expect(page.getByText(/Medicine names, doses, dates, and measured values/)).toBeVisible();
});

test('onboarding controls work by keyboard and show a visible focus treatment', async ({ page }) => {
  await page.goto('/');

  const caregiver = page.getByTestId('mode-caregiver');
  await caregiver.focus();
  await expect(caregiver).toHaveCSS('border-color', 'rgb(197, 106, 19)');
  await page.keyboard.press('Enter');
  await expect(caregiver).toHaveAttribute('aria-checked', 'true');

  const chinese = page.getByTestId('language-zh-CN');
  await chinese.focus();
  await page.keyboard.press('Enter');
  await expect(chinese).toHaveAttribute('aria-checked', 'true');

  const continueButton = page.getByRole('button', { name: 'Continue to synthetic cases' });
  await continueButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Synthetic care cases' })).toBeVisible();
});

test('core screens do not overflow at phone width or simulated 200% zoom', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startWorkspace(page, { mode: 'self', language: 'en' });

  const phoneOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
  );
  expect(phoneOverflow).toBe(false);

  await page.setViewportSize({ width: 640, height: 800 });
  await page.evaluate(() => {
    document.documentElement.style.zoom = '2';
  });
  const zoomOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
  );
  expect(zoomOverflow).toBe(false);
});
