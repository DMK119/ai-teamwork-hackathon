import { expect, test } from '@playwright/test';

test('backend exposes the Care Circle foundation', async ({ request }) => {
  const health = await request.get('http://127.0.0.1:4100/health');
  expect(health.ok()).toBeTruthy();
  await expect(health.json()).resolves.toMatchObject({
    ok: true,
    service: 'care-circle-translator',
    fixtureMode: true,
  });

  const cases = await request.get('http://127.0.0.1:4100/api/cases');
  expect(cases.ok()).toBeTruthy();
  const body = await cases.json();
  expect(body.cases).toHaveLength(4);
});
