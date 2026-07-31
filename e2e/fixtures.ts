import {
  expect,
  test as base,
  type APIRequestContext,
  type Page,
} from '@playwright/test';

type AutomaticFixtures = {
  browserHealth: void;
};

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

export const test = base.extend<AutomaticFixtures>({
  browserHealth: [
    async ({ page }, use) => {
      const failures: string[] = [];

      page.on('console', (message) => {
        if (message.type() === 'error') {
          failures.push(`console error: ${message.text()}`);
        }
      });
      page.on('pageerror', (error) => {
        failures.push(`page error: ${error.message}`);
      });
      page.on('requestfailed', (request) => {
        const url = new URL(request.url());
        if (LOCAL_HOSTS.has(url.hostname)) {
          failures.push(
            `failed local request: ${request.method()} ${request.url()} — ${
              request.failure()?.errorText ?? 'unknown error'
            }`
          );
        }
      });
      page.on('response', (response) => {
        const url = new URL(response.url());
        if (
          url.origin === 'http://127.0.0.1:4100' &&
          response.status() >= 400
        ) {
          failures.push(
            `failed API response: ${response.status()} ${response.request().method()} ${response.url()}`
          );
        }
      });

      await page.route(/^https?:\/\//, async (route) => {
        const url = new URL(route.request().url());
        if (LOCAL_HOSTS.has(url.hostname)) {
          await route.continue();
          return;
        }
        failures.push(
          `unexpected external request: ${route.request().method()} ${route.request().url()}`
        );
        await route.abort('blockedbyclient');
      });

      await use();
      expect(failures, 'browser console and network should remain clean').toEqual(
        []
      );
    },
    { auto: true },
  ],
});

export { expect };
export type { APIRequestContext, Page };
