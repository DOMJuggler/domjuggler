// Size measurement for domjuggler's published entries, in two modes:
//
//   node scripts/size.mjs           report only, never exits non-zero
//   node scripts/size.mjs --check   gate: fail if an entry exceeds its budget
//
// One script so the report and the gate can never disagree about what is being
// measured. The published split ESM is readable, so those entries are rebuilt
// with minification into a temporary directory; the already-minified standalone
// entry is measured directly from `dist/`. In report mode the only failure is
// operational — `dist/` missing, or the temporary build failing.
//
// Each public entry is a tiny re-export shim that imports one or more shared
// chunks, and those chunks import each other, so a consumer importing
// `domjuggler/core` downloads the shim plus its transitive chunk closure. We
// therefore measure the full closure of local (relative) imports reachable from
// each entry, and sum the per-file gzipped size — each chunk is a separate
// resource, separately compressed over the wire.

import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'tsdown';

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

export function collectClosure(entryFile, baseDir = distDir) {
  const seen = new Set();
  const stack = [join(baseDir, entryFile)];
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

// Measures every entry's production-minified import closure; shared by both
// modes below. Exits when dist/ is stale.
export async function measureEntries() {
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

  const measureDir = mkdtempSync(join(tmpdir(), 'domjuggler-size-'));

  try {
    // Reuse the real split-build config and override only its output concerns.
    // This avoids a second entry list drifting away from the published build.
    await build({
      clean: true,
      config: join(rootDir, 'tsdown.config.ts'),
      cwd: rootDir,
      dts: false,
      logLevel: 'silent',
      minify: true,
      outDir: measureDir,
      report: false,
      sourcemap: false,
    });

    return entries.map((entry) => {
      const baseDir =
        entry.name === 'domjuggler/standalone' ? distDir : measureDir;
      const absoluteFiles = collectClosure(entry.file, baseDir).filter((file) =>
        file.endsWith('.js'),
      );
      const { raw, gzip } = measure(absoluteFiles);
      const files = absoluteFiles.map((file) => ({
        file: relative(baseDir, file),
        raw: statSync(file).size,
      }));

      return { entry, files, raw, gzip };
    });
  } finally {
    rmSync(measureDir, { force: true, recursive: true });
  }
}

// Gzipped budget per entry, in bytes, with deliberate headroom over the
// measured production-minified size. Smallness is a core product claim, so
// `--check` fails the gate: raising a budget is a reviewed product decision,
// not a way to silence CI. Reset 2026-08-22 after making each() item/index
// accessors reactive; measured then at 7.06 / 2.49 / 5.13 / 2.27 / 5.75 KB.
//
// islands raised 2026-09-05 (2560 -> 2816), approved by the maintainer in
// review of that change. Making a direct hydrate() adopt a scheduled
// generation's token, placement, and error reporting instead of replacing it,
// plus gating every activation strategy behind one cancellation flag so a
// queued IntersectionObserver callback cannot double-report, cost 76 B. The
// entry measured 2573 B, past the old 2560 B budget, so the raise is required
// by the fix rather than taken as future headroom.
//
// standalone raised 2026-12-03 (6656 -> 6912), approved by the maintainer in
// review of that change. Running scan()'s option callbacks in a neutral
// context, and keeping teardown in LIFO order when a cleanup disposes an
// enclosing scope mid-teardown (with a guard so a stack overflow cannot make
// it loop forever), took the entry from 6644 B to 6660 B, past the old 6656 B
// budget, so the raise is required by the fixes rather than taken as future
// headroom.
//
// domjuggler raised 2026-12-06 (8192 -> 8448), approved by the maintainer in
// review of that change. Finishing a circular write's marking before it
// throws, and letting DOM bindings survive errors after their first run (with
// an `errored` memo state, so a surviving binding hears when failed inputs
// recover), took the entry from 8115 B to 8231 B, past the old 8192 B budget,
// so the raise is required by the changes rather than taken as future
// headroom.
//
// dom raised 2026-12-13 (6144 -> 6400), approved by the maintainer in review
// of that change. Judging a memo that a nested read recomputed during its own
// dependency check by that new run's sources, instead of computing it again or
// marking it failed behind its readers' backs, took the entry from 6141 B to
// 6163 B, past the old 6144 B budget, so the raise is required by the fix
// rather than taken as future headroom.
const budgets = new Map([
  ['domjuggler', 8448],
  ['domjuggler/core', 3072],
  ['domjuggler/dom', 6400],
  ['domjuggler/islands', 2816],
  ['domjuggler/standalone', 6912],
]);

/** @param {{ entry: { name: string }, gzip: number }[]} rows */
function checkBudgets(rows) {
  let failed = false;

  console.log('\nsize budget check (production-minified gzip closure)');

  for (const { entry, gzip } of rows) {
    const budget = budgets.get(entry.name);

    if (budget === undefined) {
      console.error(`  ✗ ${entry.name}: no budget defined — add one here.`);
      failed = true;
      continue;
    }

    if (gzip > budget) {
      console.error(
        `  ✗ ${entry.name}: ${kb(gzip)} exceeds its ${kb(budget)} budget`,
      );
      failed = true;
    } else {
      console.log(`  ✓ ${entry.name}: ${kb(gzip)} within ${kb(budget)}`);
    }
  }

  for (const name of budgets.keys()) {
    if (!rows.some((row) => row.entry.name === name)) {
      console.error(`  ✗ budget for unknown entry ${name} — remove or fix it.`);
      failed = true;
    }
  }

  return !failed;
}

// --- Run -------------------------------------------------------------------

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const rows = await measureEntries();

  if (process.argv.includes('--check')) {
    process.exit(checkBudgets(rows) ? 0 : 1);
  }

  const nameWidth = Math.max(
    ...rows.map((row) => row.entry.name.length),
    'Entry'.length,
  );
  const header = `${pad('Entry', nameWidth)}  ${padStart('Gzip', 10)}  ${padStart('Raw', 10)}  ${padStart('Files', 5)}`;
  console.log(
    '\ndomjuggler production size report (minified, gzipped JS, per-entry import closure)\n',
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
  console.log('and never gates the build. No published source maps are used.');
  console.log(
    'Split entries use a temporary minified build; standalone uses dist/.\n',
  );

  if (process.env.SIZE_VERBOSE) {
    for (const { entry, files } of rows) {
      console.log(`${entry.name}:`);
      for (const { file, raw } of [...files].sort((a, b) =>
        a.file.localeCompare(b.file),
      )) {
        console.log(`  ${file}  ${kb(raw)}`);
      }
      console.log('');
    }
  }
}
