import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const fixtureDirectory = path.resolve(scriptDirectory, '../fixtures');
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 800, height: 430 } });

const medicines = [
  ['case-a-apixaban-5-label.png', 'Apixaban 5 mg', 'Take ONE tablet twice daily', 'GP'],
  [
    'case-a-apixaban-2-5-label.png',
    'Apixaban 2.5 mg',
    'Take ONE tablet twice daily',
    'Pharmacy',
  ],
  ['case-a-ibuprofen-label.png', 'Ibuprofen 200 mg', 'Recorded as needed', 'GP'],
];

for (const [filename, medicine, instruction, source] of medicines) {
  await page.setContent(`
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; color: #17201d; background: #eef2ed; font-family: Arial, sans-serif; }
      main { min-height: 100vh; padding: 54px 64px; background: white; border: 12px solid #d7dfda; }
      .demo { color: #174c3c; font-size: 18px; font-weight: 800; letter-spacing: 1.4px; }
      h1 { margin: 24px 0 16px; font-size: 40px; }
      h2 { margin: 16px 0; font-size: 28px; }
      p { font-size: 21px; }
      .rule { height: 2px; margin: 22px 0; background: #c9d5cf; }
    </style>
    <main>
      <div class="demo">SYNTHETIC MEDICATION RECORD</div>
      <h1>${medicine}</h1>
      <div class="rule"></div>
      <h2>${instruction}</h2>
      <p>${source} record · Demo only · Not for clinical use</p>
    </main>
  `);
  await page.screenshot({ path: path.join(fixtureDirectory, filename), type: 'png' });
}

await browser.close();
