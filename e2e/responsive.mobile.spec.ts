import { expect, test } from './fixtures';

test('family dashboard and translation journey fits a phone viewport', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mode-self').click();
  await page.getByTestId('language-zh-CN').click();
  await page.getByRole('button', { name: '打开照护仪表板' }).click();
  await expect(page.getByRole('heading', { name: '家庭照护圈' })).toBeVisible();
  await page.getByTestId('resident-card-resident-b-translation').click();
  await page
    .getByRole('button', { name: /Open clean-pharmacy-label\.png/ })
    .click();
  await expect(page.getByTestId('translation-zh-CN')).toBeVisible();
  await expect(page.getByText('Atorvastatin', { exact: true })).toBeVisible();

  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1
    )
  ).toBe(false);
});
