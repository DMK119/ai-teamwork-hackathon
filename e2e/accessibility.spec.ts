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

  const conferenceCard = page
    .locator('[data-testid^="conference-card-"]')
    .first();
  await conferenceCard.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByTestId('conference-status')
  ).toHaveText('CONFIRMED CONFERENCE OUTCOMES');
  await expectNoAxeViolations(page, 'confirmed conference outcomes');
});

test('caregiver translation and capture review screens pass Axe', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mode-caregiver').click();
  await page.getByTestId('language-zh-CN').click();
  await page.getByRole('button', { name: 'View people I support' }).click();
  await expectNoAxeViolations(page, 'linked resident list');

  await page.getByTestId('resident-card-resident-b-translation').click();
  await page
    .getByRole('button', { name: /Open clean-discharge\.docx/ })
    .click();
  await expect(page.getByTestId('translation-zh-CN')).toBeVisible();
  await expectNoAxeViolations(page, 'source-backed translated record');

  await page.getByRole('button', { name: 'Back to resident' }).click();
  await page.getByRole('button', { name: 'Capture observation' }).click();
  await expect(
    page.getByRole('heading', { name: 'Capture an observation' })
  ).toBeVisible();
  await expectNoAxeViolations(page, 'observation capture');
});

test('status and selection meaning is exposed in text and semantics', async ({
  page,
}) => {
  await openCoordinatorWorkspace(page);
  await page.getByTestId('resident-card-resident-a-medication').click();

  await expect(page.getByTestId('reconciliation-status')).toContainText(
    'COMPARED'
  );
  await expect(page.getByTestId('signal-possible_interaction')).toContainText(
    /OPEN|REVIEWED/
  );
  await expect(
    page.getByTestId('signal-possible_interaction')
  ).toContainText('Possible interaction to confirm');

  await page.getByTestId('case-file-filter-general_practice').click();
  await expect(
    page.getByTestId('case-file-filter-general_practice')
  ).toHaveAttribute('aria-checked', 'true');
});
