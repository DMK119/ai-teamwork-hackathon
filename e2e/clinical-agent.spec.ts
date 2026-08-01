import { expect, test, type Page } from './fixtures';

async function openSelfDashboard(page: Page) {
  await page.goto('/');
  await page.getByTestId('mode-self').click();
  await page.getByRole('button', { name: 'Open care dashboard' }).click();
  await expect(page.getByRole('heading', { name: 'My care dashboard' })).toBeVisible();
}

test('resident agent provides grounded structured answers and urgent escalation', async ({ page }) => {
  await openSelfDashboard(page);
  await page.getByTestId('self-ask-agent').click();
  await expect(page.getByText('My care agent', { exact: true })).toBeVisible();

  const question = page.getByLabel('Question about this record');
  await question.fill('Show me my medication records and recent results.');
  await page.getByTestId('send-clinical-question').click();
  await expect(page.getByText('Found in the resident record')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('clinical-chat-messages').getByText('General medical information')).toBeVisible();
  await expect(page.getByText('Record sources')).toBeVisible();
  await expect(page.getByText('Relevant record entries')).toBeVisible();
  await expect(page.getByText('Numeric record trend')).toBeVisible();

  await question.fill('I have chest pain and difficulty breathing.');
  await page.getByTestId('send-clinical-question').click();
  await expect(page.getByText('Urgent health concern')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/local emergency service/)).toBeVisible();
});

test('family and clinical staff receive their own agent detail levels', async ({ page }) => {
  await openSelfDashboard(page);
  await page.getByTestId('family-agent-resident-b-translation').click();
  await expect(page.getByText('Family and caregiver agent')).toBeVisible();
  await page.getByLabel('Question about this record').fill('What did the latest test results show?');
  await page.getByTestId('send-clinical-question').click();
  await expect(page.getByText('Found in the resident record')).toBeVisible({ timeout: 15_000 });

  await page.goto('/');
  await page.getByTestId('mode-specialist').click();
  await page.getByTestId('discipline-registered_nurse').click();
  await page.getByRole('button', { name: 'View assigned residents' }).click();
  await page.getByTestId('resident-card-resident-a-medication').click();
  await page.getByTestId('open-clinical-agent').click();
  await expect(page.getByText('Clinical staff agent')).toBeVisible();
  await page.getByLabel('Question about this record').fill('Compare the latest results with previous results.');
  await page.getByTestId('send-clinical-question').click();
  await expect(page.getByText('Relevant record entries')).toBeVisible({ timeout: 15_000 });
});

test('self dashboard can add and remove an authorised family record', async ({ page }) => {
  await openSelfDashboard(page);
  await page.getByTestId('add-family-member').click();
  await page.getByLabel('Family member name').fill('Test Family Member');
  await page.getByLabel('Location or record label').fill('Home support');
  await page.getByRole('button', { name: 'Save family member' }).click();
  await expect(page.getByText('Test Family Member')).toBeVisible();

  const familyCard = page.getByText('Test Family Member').locator('..');
  await familyCard.getByRole('button', { name: 'Remove from care circle' }).click();
  await familyCard.getByRole('button', { name: 'Remove access' }).click();
  await expect(page.getByText('Test Family Member')).toHaveCount(0);
});
