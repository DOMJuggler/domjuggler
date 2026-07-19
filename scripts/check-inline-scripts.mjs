// Type-checks the inline <script type="module"> blocks in the no-bundler
// example pages. Those scripts import the standalone artifact (a copied file
// or a CDN URL), so the plain typecheck projects never see them; this script
// extracts each block, rewrites its import specifier to the root public
// surface in src/, and runs tsc --strict over the result.

import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = resolve(fileURLToPath(import.meta.url), '..');
const rootDir = resolve(scriptDir, '..');
const noBundlerDir = join(rootDir, 'examples', 'no-bundler');

// Every inline module in these pages imports the same public surface as the
// `domjuggler` root entry, whatever the concrete specifier (vendored file,
// CDN URL). Rewriting to one placeholder lets a paths mapping resolve types.
const SURFACE_SPECIFIER = 'domjuggler-inline-surface';

const pages = readdirSync(noBundlerDir, { recursive: true })
  .map(String)
  .filter((entry) => entry.endsWith('index.html'))
  .map((entry) => join(noBundlerDir, entry));

const genDir = mkdtempSync(join(tmpdir(), 'domjuggler-inline-'));
/** @type {{ generated: string, source: string }[]} */
const generated = [];

// Matches whatever attribute order, extra attributes (nonce, defer, …), or
// letter case a module script tag carries; the type attribute is checked
// separately so a spelling drift cannot silently drop a block from coverage.
// The type matcher anchors at an attribute boundary so `data-type="module"`
// is not mistaken for `type="module"`.
const SCRIPT_TAG = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
const MODULE_TYPE = /(?:^|\s)type\s*=\s*(["']?)module\1/i;

try {
  for (const page of pages) {
    const html = readFileSync(page, 'utf8');
    const scriptTags = [...html.matchAll(SCRIPT_TAG)];

    // Independent of the module-type matcher: every <script opening in the
    // page must be consumed by the tag matcher, so malformed or unclosed
    // markup fails loudly instead of silently losing coverage.
    const openings = html.match(/<script\b/gi) ?? [];

    if (openings.length !== scriptTags.length) {
      throw new Error(
        `${page}: found ${openings.length} <script opening(s) but parsed ` +
          `${scriptTags.length} complete tag(s) — fix the markup or the extractor.`,
      );
    }

    const blocks = scriptTags.filter((match) =>
      MODULE_TYPE.test(match[1] ?? ''),
    );

    // A page that carries a module-typed script must yield at least one
    // extracted block — otherwise the extractor has silently lost coverage.
    if (blocks.length === 0 && MODULE_TYPE.test(html)) {
      throw new Error(
        `Inline module script in ${page} was not extracted — fix the extractor.`,
      );
    }

    blocks.forEach((match, index) => {
      const body = (match[2] ?? '').replace(
        /(from\s+)(['"])[^'"]+\2/g,
        `$1'${SURFACE_SPECIFIER}'`,
      );

      const slug = page
        .slice(noBundlerDir.length + 1)
        .replaceAll('/', '__')
        .replace(/\.html$/, '');
      const file = join(genDir, `${slug}.${index}.ts`);

      writeFileSync(file, body);
      generated.push({ generated: file, source: page });
    });
  }

  if (generated.length === 0) {
    throw new Error('No inline module scripts found — check the extractor.');
  }

  const tsconfigPath = join(genDir, 'tsconfig.json');
  writeFileSync(
    tsconfigPath,
    JSON.stringify(
      {
        compilerOptions: {
          lib: ['ES2022', 'DOM', 'DOM.Iterable'],
          module: 'esnext',
          moduleResolution: 'bundler',
          noEmit: true,
          paths: {
            [SURFACE_SPECIFIER]: [join(rootDir, 'src', 'index.ts')],
          },
          skipLibCheck: true,
          strict: true,
          target: 'ES2022',
          types: [],
        },
        include: [join(genDir, '*.ts')],
      },
      null,
      2,
    ),
  );

  try {
    execFileSync(
      process.execPath,
      [
        join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc'),
        '-p',
        tsconfigPath,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (error) {
    const output =
      error && typeof error === 'object' && 'stdout' in error
        ? String(error.stdout)
        : String(error);

    console.error('inline no-bundler script check failed:\n');
    console.error(output);
    console.error('Generated files map back to these pages:');

    for (const { generated: file, source } of generated) {
      console.error(`  ${file} ← ${source}`);
    }

    process.exit(1);
  }

  console.log('\ninline no-bundler script check');
  console.log(
    `  ✓ ${generated.length} inline module script(s) type-check against the public surface`,
  );
} finally {
  rmSync(genDir, { force: true, recursive: true });
}
