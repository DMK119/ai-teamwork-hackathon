import { expect, test } from './fixtures';

test('caregiver resident and translation journey fits a phone viewport', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mode-caregiver').click();
  await page.getByTestId('language-zh-CN').click();
  await page.getByRole('button', { name: 'View people I support' }).click();
  await expect(page.getByText('3 RESIDENTS')).toBeVisible();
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
