import { expect, test, type Page } from './fixtures';

async function installSyntheticDeviceMedia(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async (constraints: MediaStreamConstraints) => {
          if (constraints.video) {
            const canvas = document.createElement('canvas');
            canvas.width = 640;
            canvas.height = 480;
            const context = canvas.getContext('2d');
            if (!context) throw new Error('Synthetic camera canvas unavailable.');
            let frame = 0;
            const draw = () => {
              context.fillStyle = '#f6f0dc';
              context.fillRect(0, 0, canvas.width, canvas.height);
              context.fillStyle = '#173f35';
              context.font = '32px sans-serif';
              context.fillText('Synthetic handwritten observation', 48, 120);
              context.font = '24px sans-serif';
              context.fillText(`Camera frame ${frame}`, 48, 180);
              frame += 1;
            };
            draw();
            const interval = window.setInterval(draw, 100);
            const stream = canvas.captureStream(10);
            const track = stream.getVideoTracks()[0];
            const stop = track.stop.bind(track);
            track.stop = () => {
              window.clearInterval(interval);
              stop();
            };
            return stream;
          }

          const context = new AudioContext();
          await context.resume();
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          const destination = context.createMediaStreamDestination();
          oscillator.frequency.value = 220;
          gain.gain.value = 0.05;
          oscillator.connect(gain);
          gain.connect(destination);
          oscillator.start();
          const track = destination.stream.getAudioTracks()[0];
          const stop = track.stop.bind(track);
          track.stop = () => {
            oscillator.stop();
            void context.close();
            stop();
          };
          return destination.stream;
        },
      },
    });
  });
}

async function openObservationCapture(page: Page) {
  await page.goto('/');
  await page.getByTestId('mode-specialist').click();
  await page.getByRole('button', { name: 'View assigned residents' }).click();
  await page.getByTestId('resident-card-resident-d-uncertainty').click();
  await page.getByRole('button', { name: 'Capture observation' }).click();
}

test('takes a photo from the live device camera and previews it for upload', async ({ page }) => {
  await installSyntheticDeviceMedia(page);
  await openObservationCapture(page);

  await page.getByTestId('capture-kind-photo').click();
  await page.getByTestId('start-camera').click();
  await expect(page.getByTestId('camera-preview')).toBeVisible();
  await page.getByTestId('take-photo').click();

  await expect(page.getByTestId('captured-photo-preview')).toBeVisible();
  await expect(page.getByText(/Ready: care-photo-.*\.jpg/)).toBeVisible();
  await expect(page.getByTestId('process-capture')).toBeEnabled();
  await expect(page.getByTestId('capture-file')).toHaveAttribute('capture', 'environment');
});

test('records a voice memo from the live microphone and preserves the file fallback', async ({ page }) => {
  await installSyntheticDeviceMedia(page);
  await openObservationCapture(page);

  await page.getByTestId('capture-kind-voice').click();
  await page.getByTestId('start-recording').click();
  await expect(page.getByText(/^Recording ·/)).toBeVisible();
  // Allow at least four 250 ms MediaRecorder slices so headless Chromium
  // consistently emits encoded data before the synthetic stream is stopped.
  await page.waitForTimeout(1_200);
  await page.getByTestId('stop-recording').click();

  await expect(page.getByTestId('recorded-audio')).toBeVisible();
  await expect(page.getByText(/Ready: care-voice-memo-.*\.webm/)).toBeVisible();
  await expect(page.getByTestId('process-capture')).toBeEnabled();
  await expect(page.getByTestId('capture-file')).toHaveAttribute('capture', 'user');
});

test('keeps the file fallback available when camera permission is denied', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          throw new DOMException('Permission denied', 'NotAllowedError');
        },
      },
    });
  });
  await openObservationCapture(page);

  await page.getByTestId('start-camera').click();
  await expect(page.getByText(/Camera access was blocked/)).toBeVisible();
  await expect(page.getByTestId('capture-file')).toBeVisible();
});
