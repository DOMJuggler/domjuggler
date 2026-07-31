// Opt-in semantic validation for documentation snippets.
//
// Contract: a fenced block opened as ```ts verify or ```js verify is
// extracted as a SELF-CONTAINED module (all imports written out, no ambient
// page variables) and type-checked against the real public surface in src/.
// Unmarked fences are never touched — most snippets are deliberately partial.
// `ts verify` runs under full strict; `js verify` runs under strict checkJs
// with noImplicitAny relaxed, since prose JavaScript carries no annotations.

import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = resolve(fileURLToPath(import.meta.url), '..');
const rootDir = resolve(scriptDir, '..');

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.github']);

/** @param {string} dir @returns {string[]} */
function collectMarkdown(dir) {
  /** @type {string[]} */
  const files = [];

  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);

    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(entry) && !full.includes(`${sep}examples${sep}dist`)) {
        files.push(...collectMarkdown(full));
      }
    } else if (entry.endsWith('.md')) {
      files.push(full);
    }
  }

  return files;
}

/** @type {{ body: string, extension: 'ts' | 'js', source: string }[]} */
const snippets = [];
/** @type {{ line: number, source: string }[]} */
const unclosedFences = [];

for (const file of collectMarkdown(rootDir)) {
  const lines = readFileSync(file, 'utf8').split('\n');
  /** @type {'ts' | 'js' | null} */
  let capture = null;
  /** @type {string[]} */
  let buffer = [];
  let openingLine = 0;

  for (const [lineIndex, line] of lines.entries()) {
    const open = line.match(/^\s*```(ts|js) verify\s*$/);

    if (capture === null && open) {
      capture = open[1] === 'ts' ? 'ts' : 'js';
      buffer = [];
      openingLine = lineIndex + 1;
      continue;
    }

    if (capture !== null && /^\s*```\s*$/.test(line)) {
      snippets.push({
        body: buffer.join('\n'),
        extension: capture,
        source: file,
      });
      capture = null;
      openingLine = 0;
      continue;
    }

    if (capture !== null) {
      buffer.push(line);
    }
  }

  if (capture !== null) {
    unclosedFences.push({ line: openingLine, source: file });
  }
}

console.log('\ndoc snippet check');

if (unclosedFences.length > 0) {
  console.error('doc snippet check failed: unclosed verified fence(s)');

  for (const fence of unclosedFences) {
    console.error(`  ${fence.source.slice(rootDir.length + 1)}:${fence.line}`);
  }

  process.exit(1);
}

if (snippets.length === 0) {
  console.log('  ✓ no verified fences found (opt in with ```ts verify)');
  process.exit(0);
}

const genDir = mkdtempSync(join(tmpdir(), 'domjuggler-snippets-'));
/** @type {string[]} */
const mapping = [];

try {
  const paths = {
    domjuggler: [join(rootDir, 'src', 'index.ts')],
    'domjuggler/core': [join(rootDir, 'src', 'core', 'index.ts')],
    'domjuggler/dom': [join(rootDir, 'src', 'dom', 'index.ts')],
    'domjuggler/islands': [join(rootDir, 'src', 'islands', 'index.ts')],
    'domjuggler/standalone': [join(rootDir, 'src', 'index.ts')],
  };

  const shared = {
    lib: ['ES2022', 'DOM', 'DOM.Iterable'],
    module: 'esnext',
    moduleResolution: 'bundler',
    noEmit: true,
    paths,
    skipLibCheck: true,
    strict: true,
    target: 'ES2022',
    types: [],
  };

  /** @type {Record<'ts' | 'js', string[]>} */
  const buckets = { js: [], ts: [] };

  snippets.forEach((snippet, index) => {
    const relative = snippet.source
      .slice(rootDir.length + 1)
      .replaceAll(sep, '__')
      .replace(/\.md$/, '');
    const file = join(genDir, `${relative}.${index}.${snippet.extension}`);

    writeFileSync(file, snippet.body);
    buckets[snippet.extension].push(file);
    mapping.push(`  ${file} ← ${snippet.source}`);
  });

  /** @type {[string, object, string[]][]} */
  const projects = [
    ['tsconfig.ts.json', shared, buckets.ts],
    [
      'tsconfig.js.json',
      { ...shared, allowJs: true, checkJs: true, noImplicitAny: false },
      buckets.js,
    ],
  ];

  for (const [name, compilerOptions, files] of projects) {
    if (files.length === 0) {
      continue;
    }

    const configPath = join(genDir, name);
    writeFileSync(
      configPath,
      JSON.stringify({ compilerOptions, files }, null, 2),
    );

    try {
      execFileSync(
        process.execPath,
        [
          join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc'),
          '-p',
          configPath,
        ],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
    } catch (error) {
      const output =
        error && typeof error === 'object' && 'stdout' in error
          ? String(error.stdout)
          : String(error);

      console.error('doc snippet check failed:\n');
      console.error(output);
      console.error('Generated files map back to these documents:');
      console.error(mapping.join('\n'));
      process.exit(1);
    }
  }

  console.log(
    `  ✓ ${snippets.length} verified snippet(s) type-check against the public surface`,
  );
} finally {
  rmSync(genDir, { force: true, recursive: true });
}
