import { defineConfig } from 'tsdown';

const config: ReturnType<typeof defineConfig> = defineConfig({
  entry: {
    index: 'src/index.ts',
    core: 'src/core/index.ts',
    dom: 'src/dom/index.ts',
    islands: 'src/islands/index.ts',
  },
  outDir: 'dist',
  format: ['esm'],
  platform: 'browser',
  target: ['es2022'],
  // Keep the split/bundler entries readable. Source maps are deliberately not
  // published: sourcesContent roughly doubles the package, while the readable
  // chunks already expose source-region markers for debugging. The standalone
  // no-bundler build remains the minified browser drop-in, and size tooling
  // temporarily rebuilds this split configuration with minification enabled.
  minify: false,
  clean: true,
  sourcemap: false,
  dts: {
    tsconfig: 'tsconfig.build.json',
    // Declaration maps would point at source files that are not published.
    sourcemap: false,
  },
});

export default config;
