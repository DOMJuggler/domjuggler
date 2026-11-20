// Publish-contents verification for domjuggler.
//
// Unlike the size script, this one GATES: an unexpected file in the published
// tarball is a release blocker. The published package must contain only the
// built `dist/` output, the agent guide, and the metadata npm always includes
// (package.json and the README / LICENSE files). Source, examples, tests, and
// tooling configs must never ship.
//
// It runs `npm pack --dry-run --json`, inspects the resolved file list, and
// exits non-zero if anything is outside the allow-list or if a required file
// is missing.

import { execFileSync } from 'node:child_process';

// Root-level files npm includes regardless of the `files` field. Everything
// else must live under dist/ or be listed in REQUIRED_EXTRA.
const ALLOWED_ROOT =
  /^(package\.json|readme(\..+)?|licen[cs]e(\..+)?|notice(\..+)?)$/i;

// The only files outside dist/ that ship on purpose: the Agent Skills guide
// for AI coding agents, which tools discover in node_modules. Required, so a
// change to `files` cannot silently drop it.
const REQUIRED_EXTRA = ['skills/domjuggler/SKILL.md'];

// Entry points that must always be present in a publishable build.
const REQUIRED_DIST = [
  'dist/index.js',
  'dist/index.d.ts',
  'dist/core.js',
  'dist/core.d.ts',
  'dist/dom.js',
  'dist/dom.d.ts',
  'dist/islands.js',
  'dist/islands.d.ts',
  // Self-contained, no-bundler drop-in (JS-only; no dedicated .d.ts — the
  // ./standalone subpath reuses dist/index.d.ts). A publish without it would
  // break the documented copy-from-dist and CDN paths.
  'dist/standalone/domjuggler.js',
];

function packFileList() {
  const raw = execFileSync('npm', ['pack', '--dry-run', '--json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  // `--json` prints an array; be defensive about any leading noise.
  const start = raw.indexOf('[');
  if (start === -1) throw new Error('npm pack did not return JSON');
  const report = JSON.parse(raw.slice(start));
  const pack = report[0];
  return {
    filename: pack.filename,
    entryCount: pack.entryCount,
    files: pack.files.map((file) => file.path),
  };
}

// --- Run -------------------------------------------------------------------

const { filename, entryCount, files } = packFileList();

const unexpected = files.filter(
  (path) =>
    !path.startsWith('dist/') &&
    !ALLOWED_ROOT.test(path) &&
    !REQUIRED_EXTRA.includes(path),
);
const missing = [...REQUIRED_DIST, ...REQUIRED_EXTRA].filter(
  (path) => !files.includes(path),
);

console.log('\npublish-contents check');
console.log(`  tarball: ${filename}`);
console.log(`  entries: ${entryCount}`);

let failed = false;

if (unexpected.length > 0) {
  failed = true;
  console.error(
    `\n  ✗ ${unexpected.length} unexpected file(s) would be published (only dist/, the agent guide, and package metadata may ship):`,
  );
  for (const path of unexpected) console.error(`      ${path}`);
}

if (missing.length > 0) {
  failed = true;
  console.error(
    `\n  ✗ ${missing.length} required file(s) missing from the package (run \`npm run build\` for dist/ entries):`,
  );
  for (const path of missing) console.error(`      ${path}`);
}

if (failed) {
  console.error('\npublish-contents check FAILED — release blocker.\n');
  process.exit(1);
}

console.log(
  `  ✓ all ${entryCount} files are dist/ output, the agent guide, or package metadata\n`,
);
