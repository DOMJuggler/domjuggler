import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// This config is type-checked by tsconfig.json, where ambient types are limited
// to Vitest globals; Node types are scoped to tsconfig.scripts.json. Keep the
// minimal process declaration needed to read the browser-selection variable.
declare const process: { env: Record<string, string | undefined> };

// Which browsers the browser-test project runs is selected via
// DOMJUGGLER_BROWSERS (comma-separated). `npm test`, and therefore
// `npm run check`, sets all three (chromium, firefox, webkit). Other direct
// Vitest commands default to Chromium, so focused `test:browser` and coverage
// runs only require that engine. The full matrix needs the matching Playwright
// browsers and their system deps (`npm run test:browser:install`, then
// `sudo npx playwright install-deps`).
type BrowserName = 'chromium' | 'firefox' | 'webkit';
const VALID_BROWSERS: readonly BrowserName[] = [
  'chromium',
  'firefox',
  'webkit',
];

const requestedBrowsers = (process.env.DOMJUGGLER_BROWSERS ?? 'chromium')
  .split(',')
  .map((name) => name.trim())
  .filter((name) => name.length > 0);

// Fail loudly on a typo (e.g. DOMJUGGLER_BROWSERS=chrome) instead of silently
// filtering it out, which would leave the browser project with zero instances
// and surface only as an opaque Vitest startup error.
const invalidBrowsers = requestedBrowsers.filter(
  (name) => !(VALID_BROWSERS as readonly string[]).includes(name),
);

if (requestedBrowsers.length === 0 || invalidBrowsers.length > 0) {
  throw new Error(
    `DOMJUGGLER_BROWSERS must be a comma-separated subset of ${VALID_BROWSERS.join(', ')}; ${
      invalidBrowsers.length > 0
        ? `got invalid name(s): ${invalidBrowsers.join(', ')}.`
        : 'got an empty list.'
    }`,
  );
}

const browsers = requestedBrowsers as BrowserName[];

const config: ReturnType<typeof defineConfig> = defineConfig({
  test: {
    // Optional coverage, never gating (the size/bench philosophy): measures
    // src/** only, no thresholds. `npm run test:coverage` runs unit + browser
    // on Chromium — the whole-src number; `npm run test:coverage:unit` is the
    // fast Node-only view and under-reports by design (most of src/dom and
    // src/islands is exercised by the browser project).
    coverage: {
      include: ['src/**'],
      provider: 'v8',
      reporter: ['text', 'html'],
    },
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          // Fork with --expose-gc so the retention probes can force a
          // deterministic collection via globalThis.gc. The probes skip without
          // it, so a sentinel test in cleanup-handle-retention.test.ts fails
          // the run instead if the flag is ever lost.
          pool: 'forks',
          execArgv: ['--expose-gc'],
          include: ['tests/unit/**/*.test.ts'],
          benchmark: {
            include: ['bench/**/*.bench.ts'],
            exclude: ['bench/**/*.browser.bench.ts'],
          },
        },
      },
      {
        test: {
          name: 'browser',
          include: ['tests/browser/**/*.browser.test.ts'],
          benchmark: {
            include: ['bench/**/*.browser.bench.ts'],
          },
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: browsers.map((browser) => ({ browser })),
          },
        },
      },
    ],
  },
});

export default config;
