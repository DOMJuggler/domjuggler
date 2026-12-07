import { defineConfig } from 'tsdown';

// Self-contained, no-import build for no-bundler browser use. One file with the
// full public API, loadable via <script type="module"> from a CDN or copied
// into a static site. Separate from the default (code-split) build, which is
// optimised for bundler consumers.
const config: ReturnType<typeof defineConfig> = defineConfig({
  entry: { domjuggler: 'src/index.ts' },
  outDir: 'dist/standalone',
  format: ['esm'],
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  clean: true, // only cleans dist/standalone
  sourcemap: false,
  dts: false, // JS only; package.json maps its types to dist/index.d.ts
});

export default config;
