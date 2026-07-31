import { expect, test } from '@playwright/test';

test('backend exposes the Care Circle foundation', async ({ request }) => {
  const health = await request.get('http://127.0.0.1:4100/health');
  expect(health.ok()).toBeTruthy();
  await expect(health.json()).resolves.toMatchObject({
    ok: true,
    service: 'care-circle-translator',
    fixtureMode: true,
  });

  const residents = await request.get('http://127.0.0.1:4100/api/residents', {
    headers: { 'X-Demo-Actor-Id': 'specialist-rn-demo' },
  });
  expect(residents.ok()).toBeTruthy();
  const body = await residents.json();
  expect(body.residents).toHaveLength(4);

  const denied = await request.get(
    'http://127.0.0.1:4100/api/residents/resident-b-translation',
    { headers: { 'X-Demo-Actor-Id': 'self-demo' } }
  );
  expect(denied.status()).toBe(403);
});
