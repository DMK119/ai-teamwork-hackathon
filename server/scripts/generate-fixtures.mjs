import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const fixtureDirectory = path.resolve(scriptDirectory, '../fixtures');
fs.mkdirSync(fixtureDirectory, { recursive: true });

const baseStyles = `
  * { box-sizing: border-box; }
  body {
    margin: 0;
    color: #17201d;
    background: #eef2ed;
    font-family: Arial, Helvetica, sans-serif;
  }
  .paper {
    width: 100%;
    min-height: 100vh;
    background: white;
    padding: 54px 64px;
    border: 12px solid #d7dfda;
  }
  .demo {
    color: #174c3c;
    font-size: 18px;
    font-weight: 800;
    letter-spacing: 1.4px;
  }
  h1 { margin: 18px 0 10px; font-size: 34px; }
  h2 { margin: 24px 0 8px; font-size: 28px; }
  p { margin: 10px 0; font-size: 22px; line-height: 1.45; }
  .rule { height: 2px; margin: 22px 0; background: #c9d5cf; }
`;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 800, height: 430 }, deviceScaleFactor: 1 });

await page.setContent(`
  <style>${baseStyles}</style>
  <main class="paper">
    <div class="demo">SYNTHETIC PHARMACY LABEL</div>
    <h1>Atorvastatin 20 mg</h1>
    <div class="rule"></div>
    <h2>Take ONE tablet at night</h2>
    <p>Demo Pharmacy · Not for clinical use</p>
  </main>
`);
await page.screenshot({
  path: path.join(fixtureDirectory, 'clean-pharmacy-label.png'),
  type: 'png',
});

await page.setContent(`
  <style>
    ${baseStyles}
    body { filter: contrast(0.86); }
    .paper {
      transform: rotate(-0.35deg) scale(1.01);
      background:
        linear-gradient(91deg, rgba(150,150,150,.08), transparent 34%, rgba(100,100,100,.06) 73%, transparent),
        #f9f7ef;
    }
    .unclear {
      display: inline-block;
      filter: blur(2.1px);
      opacity: .68;
      transform: translateY(1px) skew(-7deg);
      text-shadow: 2px 0 2px #777;
    }
    .smudge {
      position: absolute;
      left: 300px;
      top: 119px;
      width: 52px;
      height: 42px;
      background: rgba(90,90,90,.13);
      filter: blur(8px);
    }
  </style>
  <main class="paper">
    <div class="demo">SYNTHETIC LOW-QUALITY LABEL</div>
    <h1>Metoprolol 2<span class="unclear">5</span> mg</h1>
    <div class="smudge"></div>
    <div class="rule"></div>
    <h2>Take ONE tablet each morning</h2>
    <p>Demo Pharmacy · Check unclear text before confirming</p>
  </main>
`);
await page.screenshot({
  path: path.join(fixtureDirectory, 'uncertain-metoprolol-label.jpg'),
  type: 'jpeg',
  quality: 58,
});

await page.setViewportSize({ width: 900, height: 620 });
await page.setContent(`
  <style>
    ${baseStyles}
    body { background: #d8dbd4; }
    .paper {
      min-height: 620px;
      transform: rotate(.45deg);
      padding: 48px 60px;
      background:
        repeating-linear-gradient(#fffdf4 0 42px, #b8d0df 43px 44px);
      border: 10px solid #e7e1cd;
    }
    .demo { font-family: Arial, sans-serif; font-size: 16px; }
    .hand {
      color: #1f3657;
      font-family: "Bradley Hand", "Comic Sans MS", cursive;
      font-size: 34px;
      line-height: 1.55;
      transform: rotate(-.3deg);
    }
  </style>
  <main class="paper">
    <div class="demo">SYNTHETIC HANDWRITTEN ROUNDS NOTE</div>
    <p class="hand">31 July, 9:20 am</p>
    <p class="hand">Walked to dining room with frame.</p>
    <p class="hand">Left knee sore after physio.</p>
    <p class="hand">RN to mention at afternoon handover.</p>
  </main>
`);
await page.screenshot({
  path: path.join(fixtureDirectory, 'handwritten-rounds-note.png'),
  type: 'png',
});

await page.setViewportSize({ width: 794, height: 1123 });
await page.setContent(`
  <style>
    ${baseStyles}
    @page { size: A4; margin: 0; }
    .paper { border: 0; padding: 72px; }
  </style>
  <main class="paper">
    <div class="demo">SYNTHETIC AFTER-VISIT SUMMARY</div>
    <h1>Riverside Family Practice</h1>
    <p><strong>Date:</strong> 1 July 2026</p>
    <div class="rule"></div>
    <h2>Medicine recorded</h2>
    <p><strong>Apixaban 5 mg</strong> — take one tablet twice daily.</p>
    <h2>Follow-up recorded</h2>
    <p>Blood test due 15 July 2026.</p>
    <div class="rule"></div>
    <p>Demo document only · Not for clinical use</p>
  </main>
`);
await page.pdf({
  path: path.join(fixtureDirectory, 'clean-after-visit.pdf'),
  format: 'A4',
  printBackground: true,
});

await browser.close();

const temporaryHtmlPath = path.join(fixtureDirectory, '.clean-discharge-source.html');
fs.writeFileSync(
  temporaryHtmlPath,
  `<!doctype html>
  <html>
    <head><meta charset="utf-8"><title>Synthetic Discharge Summary</title></head>
    <body>
      <h1>Synthetic Discharge Summary</h1>
      <p>Harbour Hospital</p>
      <p>Date: 18 June 2026</p>
      <p>Metformin 500 mg with breakfast.</p>
      <p>Book a GP appointment by 25 June 2026.</p>
      <p>Demo document only. Not for clinical use.</p>
    </body>
  </html>`
);
execFileSync('/usr/bin/textutil', [
  '-convert',
  'docx',
  '-output',
  path.join(fixtureDirectory, 'clean-discharge.docx'),
  temporaryHtmlPath,
]);
fs.unlinkSync(temporaryHtmlPath);

const sampleRate = 16_000;
const seconds = 1;
const audioBytes = sampleRate * seconds * 2;
const wav = Buffer.alloc(44 + audioBytes);
wav.write('RIFF', 0, 'ascii');
wav.writeUInt32LE(36 + audioBytes, 4);
wav.write('WAVE', 8, 'ascii');
wav.write('fmt ', 12, 'ascii');
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(sampleRate, 24);
wav.writeUInt32LE(sampleRate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36, 'ascii');
wav.writeUInt32LE(audioBytes, 40);
fs.writeFileSync(path.join(fixtureDirectory, 'uncertain-hydration-memo.wav'), wav);

console.log(`Generated six synthetic fixtures in ${fixtureDirectory}`);
