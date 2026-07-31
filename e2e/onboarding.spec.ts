import { expect, test, type Page } from '@playwright/test';

async function startWorkspace(
  page: Page,
  options: {
    mode: 'self' | 'caregiver' | 'specialist';
    language: 'en' | 'zh-CN';
    discipline?: 'registered_nurse' | 'physiotherapy' | 'dietetics' | 'general_practice';
  }
) {
  await page.goto('/');
  await expect(page.getByTestId('safety-banner')).toContainText('Not medical advice');
  await page.getByTestId(`mode-${options.mode}`).click();
  if (options.mode === 'specialist') {
    await page.getByTestId(`discipline-${options.discipline ?? 'registered_nurse'}`).click();
  }
  await page.getByTestId(`language-${options.language}`).click();
  const buttonName =
    options.mode === 'self'
      ? 'Open my care record'
      : options.mode === 'caregiver'
        ? 'View people I support'
        : 'View assigned residents';
  await page.getByRole('button', { name: buttonName }).click();
}

test('self-managed onboarding exposes only the person’s own record', async ({ page }) => {
  await startWorkspace(page, { mode: 'self', language: 'en' });
  await expect(page.getByRole('heading', { name: 'My care record' })).toBeVisible();
  await expect(page.getByText('1 RESIDENT')).toBeVisible();
  await expect(page.getByTestId('resident-card-resident-a-medication')).toBeVisible();
  await expect(page.getByTestId('resident-card-resident-b-translation')).toHaveCount(0);

  await page.getByTestId('resident-card-resident-a-medication').click();
  await expect(page.getByRole('heading', { name: 'Margaret Lewis' })).toBeVisible();
  await expect(page.getByText('Banksia · Room 12', { exact: true }).last()).toBeVisible();
});

test('caregiver sees and opens every linked resident', async ({ page }) => {
  await startWorkspace(page, { mode: 'caregiver', language: 'zh-CN' });
  await expect(page.getByRole('heading', { name: 'People I support' })).toBeVisible();
  await expect(page.getByText('3 RESIDENTS')).toBeVisible();

  const residents = [
    ['resident-b-translation', 'Wei Li'],
    ['resident-c-follow-up', 'George Patel'],
    ['resident-d-uncertainty', 'Evelyn Hart'],
  ] as const;
  for (const [residentId, name] of residents) {
    await page.getByTestId(`resident-card-${residentId}`).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(page.getByTestId('resident-language-value')).toHaveText('简体中文');
    await page.getByRole('button', { name: 'Back to residents' }).click();
  }
});

test('specialist chooses a discipline and opens every assigned resident', async ({ page }) => {
  await startWorkspace(page, {
    mode: 'specialist',
    language: 'en',
    discipline: 'physiotherapy',
  });
  await expect(page.getByRole('heading', { name: 'Assigned residents' })).toBeVisible();
  await expect(page.getByText('Care specialist · physiotherapy')).toBeVisible();
  await expect(page.getByText('4 RESIDENTS')).toBeVisible();

  for (const [residentId, name] of [
    ['resident-a-medication', 'Margaret Lewis'],
    ['resident-b-translation', 'Wei Li'],
    ['resident-c-follow-up', 'George Patel'],
    ['resident-d-uncertainty', 'Evelyn Hart'],
  ] as const) {
    await page.getByTestId(`resident-card-${residentId}`).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await page.getByRole('button', { name: 'Back to residents' }).click();
  }
});

test('onboarding controls work by keyboard and show a visible focus treatment', async ({ page }) => {
  await page.goto('/');
  const specialist = page.getByTestId('mode-specialist');
  await specialist.focus();
  await expect(specialist).toHaveCSS('border-color', 'rgb(197, 106, 19)');
  await page.keyboard.press('Enter');
  await expect(specialist).toHaveAttribute('aria-checked', 'true');

  const gp = page.getByTestId('discipline-general_practice');
  await gp.focus();
  await page.keyboard.press('Enter');
  await expect(gp).toHaveAttribute('aria-checked', 'true');

  const continueButton = page.getByRole('button', { name: 'View assigned residents' });
  await expect(continueButton).toBeEnabled();
  await continueButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Assigned residents' })).toBeVisible();
});

test('core screens do not overflow at phone width or simulated 200% zoom', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startWorkspace(page, { mode: 'caregiver', language: 'en' });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    )
  ).toBe(false);

  await page.setViewportSize({ width: 640, height: 800 });
  await page.evaluate(() => {
    document.documentElement.style.zoom = '2';
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    )
  ).toBe(false);
});
