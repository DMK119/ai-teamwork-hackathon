import AxeBuilder from '@axe-core/playwright';

import { expect, test, type Page } from './fixtures';

async function expectNoAxeViolations(page: Page, screenName: string) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      targets: violation.nodes.map((node) => node.target.join(' ')),
    })),
    `${screenName} should have no WCAG A/AA Axe violations`
  ).toEqual([]);
}

async function openCoordinatorWorkspace(page: Page) {
  await page.goto('/');
  await page.getByTestId('mode-specialist').focus();
  await page.keyboard.press('Enter');
  await page.getByTestId('discipline-coordinator').focus();
  await page.keyboard.press('Enter');
  await page
    .getByRole('button', { name: 'View assigned residents' })
    .focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Assigned residents' })
  ).toBeVisible();
}

test('core staff screens pass Axe and remain keyboard operable', async ({
  page,
}) => {
  await page.goto('/');
  await expectNoAxeViolations(page, 'role and language onboarding');

  await openCoordinatorWorkspace(page);
  await expectNoAxeViolations(page, 'assigned resident list');

  const residentCard = page.getByTestId(
    'resident-card-resident-c-follow-up'
  );
  await residentCard.focus();
  await expect
    .poll(() =>
      residentCard.evaluate((element) => {
        const style = window.getComputedStyle(element);
        return (
          style.outlineStyle !== 'none' ||
          style.boxShadow !== 'none' ||
          style.borderColor === 'rgb(197, 106, 19)'
        );
      })
    )
    .toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'George Patel' })).toBeVisible();
  await expectNoAxeViolations(page, 'resident profile and case file');

});

test('family translation and capture review screens pass Axe', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mode-self').click();
  await page.getByTestId('language-zh-CN').click();
  await page.getByRole('button', { name: '打开照护仪表板' }).click();
  await expectNoAxeViolations(page, 'self and family dashboard');

  await page.getByTestId('resident-card-resident-b-translation').click();
  await page
    .getByRole('button', { name: /Open clean-discharge\.docx/ })
    .click();
  await expect(page.getByTestId('translation-zh-CN')).toBeVisible();
  await expectNoAxeViolations(page, 'source-backed translated record');

  await page.getByRole('button', { name: '返回住民记录' }).click();
  await page.getByRole('button', { name: '记录观察' }).click();
  await expect(
    page.getByRole('heading', { name: '记录一项观察' })
  ).toBeVisible();
  await expectNoAxeViolations(page, 'observation capture');
});

test('case-file selection meaning is exposed in text and semantics', async ({
  page,
}) => {
  await openCoordinatorWorkspace(page);
  await page.getByTestId('resident-card-resident-a-medication').click();

  await expect(page.getByText('Cross-discipline signals')).toHaveCount(0);
  await expect(page.getByText('Conference outcomes')).toHaveCount(0);

  await page.getByTestId('case-file-filter-general_practice').click();
  await expect(
    page.getByTestId('case-file-filter-general_practice')
  ).toHaveAttribute('aria-checked', 'true');
});
