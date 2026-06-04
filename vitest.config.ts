import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// Minimal ambient typing for the Node `process` global so this config can read
// an env var without depending on @types/node (which the repo intentionally
// avoids — see examples/tsconfig.json).
declare const process: { env: Record<string, string | undefined> };

// Which browsers the browser-test project runs is selected via
// DOMJUGGLER_BROWSERS (comma-separated). `npm test` sets all three
// (chromium,firefox,webkit); everything else defaults to chromium, so `check`
// and the focused `test:browser` stay green on any machine. The full matrix
// needs the matching Playwright browsers and their system deps
// (`npm run test:browser:install`, then `sudo npx playwright install-deps`).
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
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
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
