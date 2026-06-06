// Copies the standalone drop-in build into the static-dropin example's vendor/
// folder so the demo loads the *real* artifact a consumer would copy.
//
// The vendor file is generated output (gitignored), so this is a required setup
// step for the demo — run it after `npm run build`. Kept separate from
// `examples:build` (Vite) because that path aliases bare specifiers to `src/`;
// this demo must load the built single file instead.

import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(scriptDir, '..');

const source = resolve(rootDir, 'dist/standalone/domjuggler.js');
const destDir = resolve(rootDir, 'examples/no-bundler/static-dropin/vendor');
const dest = resolve(destDir, 'domjuggler.js');

if (!existsSync(source)) {
  console.error(
    `sync-dropin-example: ${source} not found. Run \`npm run build\` first.`,
  );
  process.exit(1);
}

mkdirSync(destDir, { recursive: true });
copyFileSync(source, dest);

console.log(`sync-dropin-example: copied standalone build →\n  ${dest}`);
