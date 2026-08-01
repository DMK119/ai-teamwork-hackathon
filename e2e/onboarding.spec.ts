import { expect, test, type Page } from './fixtures';

async function startWorkspace(
  page: Page,
  options: {
    mode: 'self' | 'caregiver' | 'specialist';
    language: 'en' | 'zh-CN';
    discipline?: 'registered_nurse' | 'physiotherapy' | 'dietetics' | 'general_practice';
  }
) {
  await page.goto('/');
  await page.getByTestId(`mode-${options.mode}`).click();
  if (options.mode === 'specialist') {
    await page.getByTestId(`discipline-${options.discipline ?? 'registered_nurse'}`).click();
  }
  await page.getByTestId(`language-${options.language}`).click();
  const buttonName = options.language === 'zh-CN'
    ? options.mode === 'self'
      ? '打开照护仪表板'
      : options.mode === 'caregiver'
        ? '查看我支持的人'
        : '查看分配的住民'
    : options.mode === 'self'
      ? 'Open care dashboard'
      : options.mode === 'caregiver'
        ? 'View people I support'
        : 'View assigned residents';
  await page.getByRole('button', { name: buttonName }).click();
}

test('self-managed onboarding opens a dedicated personal care dashboard', async ({ page }) => {
  await startWorkspace(page, { mode: 'self', language: 'en' });
  await expect(page.getByRole('heading', { name: 'My care dashboard' })).toBeVisible();
  await expect(page.getByTestId('self-care-dashboard')).toBeVisible();
  await expect(page.getByText('Margaret Lewis')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Family care circle' })).toBeVisible();
  await page.getByRole('button', { name: 'Open full record' }).click();
  await expect(page.getByRole('heading', { name: 'Margaret Lewis' })).toBeVisible();
  await expect(page.getByText('Banksia · Room 12', { exact: true }).last()).toBeVisible();
});

test('combined self and family dashboard opens every linked family record', async ({ page }) => {
  await startWorkspace(page, { mode: 'self', language: 'zh-CN' });
  await expect(page.getByRole('heading', { name: '我的照护仪表板' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '家庭照护圈' })).toBeVisible();

  const residents = [
    ['resident-b-translation', 'Wei Li'],
    ['resident-c-follow-up', 'George Patel'],
    ['resident-d-uncertainty', 'Evelyn Hart'],
  ] as const;
  for (const [residentId, name] of residents) {
    await page.getByTestId(`resident-card-${residentId}`).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(page.getByTestId('resident-language-value')).toHaveText('简体中文');
    await page.getByRole('button', { name: '← 返回仪表板' }).click();
  }
});

test('authorised caregiver opens the people they support and their record agent', async ({ page }) => {
  await startWorkspace(page, { mode: 'caregiver', language: 'en' });
  await expect(page.getByRole('heading', { name: 'People I support' })).toBeVisible();
  await expect(page.getByText('3 RESIDENTS')).toBeVisible();
  await page.getByTestId('resident-card-resident-b-translation').click();
  await page.getByTestId('open-clinical-agent').click();
  await expect(page.getByText('Family and caregiver agent', { exact: true })).toBeVisible();
});

test('specialist chooses a discipline and opens every assigned resident', async ({ page }) => {
  await startWorkspace(page, {
    mode: 'specialist',
    language: 'en',
    discipline: 'physiotherapy',
  });
  await expect(page.getByRole('heading', { name: 'Assigned residents' })).toBeVisible();
  await expect(page.getByText('Care Specialist · Physiotherapy')).toBeVisible();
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
  await startWorkspace(page, { mode: 'self', language: 'en' });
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
