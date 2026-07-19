// Size-reporting script for domjuggler.
//
// Prints the raw and gzipped size of each published entry, measured against the
// real built `dist/` output so the numbers match what a consumer downloads.
//
// Important: this script REPORTS, it never GATES. It never exits non-zero
// because an entry is large. The only failure mode is an operational one:
// `dist/` is missing, so there is nothing to measure. The gating size budgets
// live in `check-size.mjs`, which imports this file's measurement so both
// always agree on what is measured.
//
// Each public entry is a tiny re-export shim that imports one or more shared
// chunks, and those chunks import each other, so a consumer importing
// `domjuggler/core` downloads the shim plus its transitive chunk closure. We
// therefore measure the full closure of local (relative) imports reachable from
// each entry, and sum the per-file gzipped size — each chunk is a separate
// resource, separately compressed over the wire.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(scriptDir, '..');
const distDir = join(rootDir, 'dist');

// Public entries measured by the size report.
export const entries = [
  { name: 'domjuggler', file: 'index.js' },
  { name: 'domjuggler/core', file: 'core.js' },
  { name: 'domjuggler/dom', file: 'dom.js' },
  { name: 'domjuggler/islands', file: 'islands.js' },
  // The no-bundler drop-in: the full public surface inlined into one
  // import-free file (its closure is just itself).
  {
    name: 'domjuggler/standalone',
    file: 'standalone/domjuggler.js',
  },
];

// Matches the specifier in any `... from "x"` clause (static import or
// re-export) plus bare `import "x"` and dynamic `import("x")`. Whitespace
// around `from` and `import` is optional so it stays correct against the
// minified build output (`from"./x.js"`), not only unminified code. Only
// relative specifiers are followed; dist chunks reference each other by
// relative path.
const SPECIFIER =
  /\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']/g;

export function collectClosure(entryFile) {
  const seen = new Set();
  const stack = [join(distDir, entryFile)];
  while (stack.length > 0) {
    const file = stack.pop();
    if (file === undefined || seen.has(file)) continue;
    seen.add(file);
    const code = readFileSync(file, 'utf8');
    SPECIFIER.lastIndex = 0;
    let match = SPECIFIER.exec(code);
    while (match !== null) {
      const specifier = match[1] ?? match[2];
      match = SPECIFIER.exec(code);
      if (!specifier?.startsWith('.')) continue;
      const dep = resolve(dirname(file), specifier);
      if (!seen.has(dep)) stack.push(dep);
    }
  }
  return [...seen];
}

export function measure(files) {
  let raw = 0;
  let gzip = 0;
  for (const file of files) {
    const content = readFileSync(file);
    raw += content.byteLength;
    gzip += gzipSync(content, { level: 9 }).byteLength;
  }
  return { raw, gzip };
}

export function kb(bytes) {
  return `${(bytes / 1024).toFixed(2)} KB`;
}

function pad(text, width) {
  return text.padEnd(width);
}

function padStart(text, width) {
  return text.padStart(width);
}

// Measures every entry's built import closure; shared by the report below
// and by the check-size gate. Exits the process when dist/ is stale.
export function measureEntries() {
  if (!existsSync(distDir)) {
    console.error('size: dist/ not found. Run `npm run build` first.');
    process.exit(1);
  }

  const missingEntries = entries.filter(
    (entry) => !existsSync(join(distDir, entry.file)),
  );
  if (missingEntries.length > 0) {
    console.error(
      `size: missing built entries: ${missingEntries.map((entry) => entry.file).join(', ')}. Run \`npm run build\` first.`,
    );
    process.exit(1);
  }

  return entries.map((entry) => {
    const files = collectClosure(entry.file).filter((file) =>
      file.endsWith('.js'),
    );
    const { raw, gzip } = measure(files);
    return { entry, files, raw, gzip };
  });
}

// --- Run -------------------------------------------------------------------

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const rows = measureEntries();

  const nameWidth = Math.max(
    ...rows.map((row) => row.entry.name.length),
    'Entry'.length,
  );
  const header = `${pad('Entry', nameWidth)}  ${padStart('Gzip', 10)}  ${padStart('Raw', 10)}  ${padStart('Files', 5)}`;
  console.log(
    '\ndomjuggler size report (gzipped JS, per-entry import closure)\n',
  );
  console.log(header);
  console.log('-'.repeat(header.length + 8));

  for (const { entry, files, raw, gzip } of rows) {
    console.log(
      `${pad(entry.name, nameWidth)}  ${padStart(kb(gzip), 10)}  ${padStart(kb(raw), 10)}  ${padStart(String(files.length), 5)}`,
    );
  }

  console.log(
    '\nNotes: gzip is summed per file (each chunk is a separate resource). Entries',
  );
  console.log(
    'share chunks, so per-entry sizes are not additive. This reports size only',
  );
  console.log('and never gates the build. Source maps (.map) are excluded.\n');

  if (process.env.SIZE_VERBOSE) {
    for (const { entry, files } of rows) {
      console.log(`${entry.name}:`);
      for (const file of files.sort()) {
        console.log(`  ${relative(distDir, file)}  ${kb(statSync(file).size)}`);
      }
      console.log('');
    }
  }
}
