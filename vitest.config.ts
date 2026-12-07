import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { playwright } from '@vitest/browser-playwright';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

// This config is type-checked by tsconfig.json, where ambient types are limited
// to Vitest globals; the node: imports above resolve through the Node types
// that Vite's own declarations reference. Keep the minimal process declaration
// needed to read the browser- and target-selection variables.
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

// DOMJUGGLER_TARGET points the browser-test project at built output instead of
// src/, because a bundler or minifier change can alter behavior while every
// source test still passes. `standalone` sends all four public entries to the
// single-file build, so the tests share its one reactive graph; `split` sends
// each entry to its own dist/ file. Unset, the browser tests run against src/.
// `npm run test:dist` runs both targets after `npm run build`. The unit project
// always stays on src/, since some unit tests import internals.
type BuildTarget = 'split' | 'standalone';
type EntryFiles = Record<'core' | 'dom' | 'index' | 'islands', string>;

const STANDALONE_FILE = 'dist/standalone/domjuggler.js';
const BUILD_TARGETS: Record<BuildTarget, EntryFiles> = {
  split: {
    core: 'dist/core.js',
    dom: 'dist/dom.js',
    index: 'dist/index.js',
    islands: 'dist/islands.js',
  },
  standalone: {
    core: STANDALONE_FILE,
    dom: STANDALONE_FILE,
    index: STANDALONE_FILE,
    islands: STANDALONE_FILE,
  },
};

const fromRoot = (path: string): string =>
  fileURLToPath(new URL(path, import.meta.url));

const requestedTarget = process.env.DOMJUGGLER_TARGET;

if (
  requestedTarget !== undefined &&
  requestedTarget !== 'split' &&
  requestedTarget !== 'standalone'
) {
  throw new Error(
    `DOMJUGGLER_TARGET must be "standalone" or "split"; got ${JSON.stringify(requestedTarget)}.`,
  );
}

const buildTarget: BuildTarget | undefined = requestedTarget;
const builtEntries =
  buildTarget === undefined ? undefined : BUILD_TARGETS[buildTarget];

// Checked up front because Vite would otherwise blame the source specifier it
// could not redirect ("Failed to resolve import ../../src/core/index.js"),
// which points at src/ rather than at the missing build.
if (buildTarget !== undefined && builtEntries !== undefined) {
  const missingFiles = [...new Set(Object.values(builtEntries))].filter(
    (file) => !existsSync(fromRoot(file)),
  );

  if (missingFiles.length > 0) {
    throw new Error(
      `DOMJUGGLER_TARGET=${buildTarget} needs built output that is missing: ${missingFiles.join(', ')}. Run \`npm run build\` first.`,
    );
  }
}

// The browser tests reach the library only through these four specifiers, so
// one alias per entry moves the whole suite onto a build.
const entryAliases = (files: EntryFiles) => [
  {
    find: /^\.\.\/\.\.\/src\/core\/index\.js$/,
    replacement: fromRoot(files.core),
  },
  {
    find: /^\.\.\/\.\.\/src\/dom\/index\.js$/,
    replacement: fromRoot(files.dom),
  },
  {
    find: /^\.\.\/\.\.\/src\/islands\/index\.js$/,
    replacement: fromRoot(files.islands),
  },
  { find: /^\.\.\/\.\.\/src\/index\.js$/, replacement: fromRoot(files.index) },
];

// Anything else that resolves into src/ would run against src/ under a build
// target, whether a test imports it or a helper it uses does, and whatever the
// specifier looks like. Alone it passes without testing the build; next to a
// redirected entry it loads a second reactive graph. So a build-target run
// refuses it, naming the import. Redirected entries never reach this hook,
// because the alias plugin resolves them first. Resolved ids are compared
// without their query and with forward slashes, the way Vite writes them.
const builtTargetOnly = (target: BuildTarget): Plugin => {
  const srcDir = `${fromRoot('src').replaceAll('\\', '/')}/`;

  return {
    enforce: 'pre',
    name: 'domjuggler:built-target-only',
    async resolveId(source, importer, options) {
      const resolved = await this.resolve(source, importer, {
        ...options,
        skipSelf: true,
      });
      const file = resolved?.id.split('?', 1)[0]?.replaceAll('\\', '/');

      if (file?.startsWith(srcDir)) {
        throw new Error(
          `${importer ?? 'A test entry'} imports ${source}, which resolves to ${file} instead of the DOMJUGGLER_TARGET=${target} build. Reach the library only from tests/browser/, through ../../src/index.js or ../../src/{core,dom,islands}/index.js.`,
        );
      }

      return resolved;
    },
  };
};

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
        // Vite keys its pre-bundled dependencies on the plugin list and aliases,
        // and when the key changes it rebuilds them and logs "Re-optimizing
        // dependencies because vite config has changed". So each target keeps
        // its own cache folder, and forwardConsole is pinned: Vite turns it on,
        // adding a plugin, only when it detects an AI coding agent, which would
        // give agent and human runs different keys.
        cacheDir: `node_modules/.vite/browser-${buildTarget ?? 'src'}`,
        server: { forwardConsole: false },
        plugins:
          buildTarget === undefined ? [] : [builtTargetOnly(buildTarget)],
        resolve: {
          alias: builtEntries === undefined ? [] : entryAliases(builtEntries),
        },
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
