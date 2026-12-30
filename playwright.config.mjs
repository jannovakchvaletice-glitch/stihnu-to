// Testy v prohlížeči: lokální worker (wrangler dev) + podvržené externí služby (e2e/helpers/mock.mjs).
// Hesla zde jsou jen testovací (otisky SHA-256 slov „test-admin“ a „test-read“) a platí pouze pro lokální běh.
import { defineConfig } from '@playwright/test';
const PORT = 8799;
export default defineConfig({
  testDir: 'e2e',
  timeout: 60000,
  workers: 1,               // sdílené lokální KV a rate limity
  reporter: [['list']],
  outputDir: '.wrangler/pw-results',
  use: {
    baseURL: 'http://127.0.0.1:' + PORT,
    viewport: { width: 390, height: 800 },
    deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    locale: 'cs-CZ', timezoneId: 'Europe/Prague',
    serviceWorkers: 'allow',
    trace: 'off',
  },
  webServer: {
    command: 'npx wrangler dev --port ' + PORT + ' --ip 127.0.0.1 --persist-to .wrangler/e2e-state --var ADMIN_HASH:db09d473d4b6461b91bfa47e4fed3ef55e0234df4132ca7a827b0a69e8927cac --var READ_HASH:879735fccd74cf3d64936bc9cf84ef64c5f6cd97d9f9a58bbf131fddd9999624',
    url: 'http://127.0.0.1:' + PORT + '/app/manifest.json',
    reuseExistingServer: true, timeout: 90000,
    env: { WRANGLER_SEND_METRICS: 'false' },
  },
});
