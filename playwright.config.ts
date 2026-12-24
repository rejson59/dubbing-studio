import { defineConfig } from '@playwright/test';

const PORT = 4319;

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  // In CI a failed test is named right in the pull request.
  reporter: process.env.CI ? [['github'], ['line']] : 'line',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    serviceWorkers: 'block',
    permissions: ['microphone'],
    trace: 'retain-on-failure',
    launchOptions: {
      // Set CHROMIUM_PATH to use a browser that Playwright did not install itself.
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: [
        '--no-sandbox',
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
        ...(process.env.CHROMIUM_ARGS?.split(' ') ?? []),
      ],
    },
  },
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
