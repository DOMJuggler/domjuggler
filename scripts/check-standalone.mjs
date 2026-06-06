// Built-package export smoke test for the no-bundler standalone build.
//
// Unlike tests/unit/exports.test.ts (which imports `src/`), this script GATES on
// the *built, packaged* shape: it dynamically imports the package self-reference
// `domjuggler/standalone`, which Node resolves through this package's own `name`
// + `exports` map (no install needed). That makes it fail when:
//   - the `./standalone` subpath is missing or miswired in package.json
//     (`ERR_PACKAGE_PATH_NOT_EXPORTED`), or
//   - the mapped file (dist/standalone/domjuggler.js) is absent or empty.
//
// It also self-imports the root `domjuggler` entry to catch a broken main entry,
// asserts every public export name is present and callable, asserts the built
// file is genuinely self-contained (zero module imports — the documented
// "copy one file" promise), and asserts the standalone surface matches the root
// entry exactly. Module eval touches no DOM, so it runs in plain Node. Run it
// after `npm run build`.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(scriptDir, '..');
const physicalPath = resolve(rootDir, 'dist/standalone/domjuggler.js');

// The full public surface — must match src/index.ts. All are callable.
const EXPECTED = [
  'batch',
  'effect',
  'memo',
  'onCleanup',
  'root',
  'signal',
  'untrack',
  'attr',
  'classList',
  'each',
  'enhance',
  'mount',
  'on',
  'prop',
  'style',
  'text',
  'when',
  'createIslandRuntime',
];

/** @param {unknown} error */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

/** @param {unknown} error */
function codeOf(error) {
  return error && typeof error === 'object' && 'code' in error
    ? /** @type {{ code?: string }} */ (error).code
    : undefined;
}

function assertSurface(label, mod) {
  const missing = EXPECTED.filter((name) => typeof mod[name] !== 'function');
  if (missing.length > 0) {
    throw new Error(
      `${label}: ${missing.length} expected export(s) missing or not callable: ${missing.join(', ')}`,
    );
  }
  return Object.keys(mod).length;
}

// Detects real ES module imports/exports-with-specifier — the thing that breaks
// the "copy one file" promise if tsdown ever code-splits. Matches
// `import … from "x"`, `export … from "x"`, bare `import "x"`, and dynamic
// `import("x")`. A `from` must be followed by a quote, so method calls like
// `Array.from(...)` are not false positives. Local `export { … }` (no specifier)
// is fine and not matched.
const MODULE_SPECIFIER =
  /\bfrom\s*["'][^"']+["']|\bimport\s*\(|\bimport\s*["']/g;

function assertSelfContained(filePath) {
  const hits = readFileSync(filePath, 'utf8').match(MODULE_SPECIFIER);
  if (hits) {
    throw new Error(
      `dist/standalone/domjuggler.js is not self-contained — found ${hits.length} module import(s)/re-export(s): ${[
        ...new Set(hits),
      ].join(
        ', ',
      )}. The standalone build must inline everything into one import-free file.`,
    );
  }
}

function assertSameSurface(rootMod, standaloneMod) {
  const rootKeys = Object.keys(rootMod);
  const standaloneKeys = Object.keys(standaloneMod);
  const onlyRoot = rootKeys.filter((name) => !standaloneKeys.includes(name));
  const onlyStandalone = standaloneKeys.filter(
    (name) => !rootKeys.includes(name),
  );
  if (onlyRoot.length > 0 || onlyStandalone.length > 0) {
    throw new Error(
      `standalone surface differs from the domjuggler root entry — only in root: [${onlyRoot.join(
        ', ',
      )}]; only in standalone: [${onlyStandalone.join(', ')}].`,
    );
  }
}

async function importStandalone() {
  try {
    // Self-reference: resolves through package.json `name` + `exports`.
    return await import('domjuggler/standalone');
  } catch (error) {
    // Clarify whether the wiring (exports map) or the file itself is at fault.
    if (!existsSync(physicalPath)) {
      throw new Error(
        `dist/standalone/domjuggler.js is missing — run \`npm run build\`. (self-import error: ${messageOf(error)})`,
      );
    }
    const hint =
      codeOf(error) === 'ERR_PACKAGE_PATH_NOT_EXPORTED'
        ? 'the "./standalone" subpath is not wired in package.json `exports`'
        : `self-reference import failed: ${messageOf(error)}`;
    // Fall back to the physical file so we can still validate the build output.
    const mod = await import(pathToFileURL(physicalPath).href);
    assertSurface('dist/standalone/domjuggler.js (physical)', mod);
    throw new Error(
      `the physical standalone file is valid, but ${hint} — fix package.json \`exports\`.`,
    );
  }
}

// --- Run -------------------------------------------------------------------

console.log('\nstandalone export smoke check');

let failed = false;
try {
  const standalone = await importStandalone();
  const count = assertSurface("import('domjuggler/standalone')", standalone);
  console.log(
    `  ✓ domjuggler/standalone resolves and exports all ${EXPECTED.length} names (${count} total)`,
  );

  assertSelfContained(physicalPath);
  console.log(
    '  ✓ dist/standalone/domjuggler.js is self-contained (zero module imports)',
  );

  const root = await import('domjuggler');
  assertSurface("import('domjuggler')", root);
  assertSameSurface(root, standalone);
  console.log(
    '  ✓ domjuggler (root entry) resolves; standalone surface matches it exactly',
  );
} catch (error) {
  failed = true;
  console.error(`\n  ✗ ${messageOf(error)}`);
}

if (failed) {
  console.error('\nstandalone export smoke check FAILED — release blocker.\n');
  process.exit(1);
}

console.log('  ✓ all good\n');
