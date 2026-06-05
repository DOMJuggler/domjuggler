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
  // Ship minified ESM: the published files are loaded directly in the browser
  // (domjuggler requires no bundler), so the consumer downloads exactly this.
  // tsdown's native Oxc minifier mangles locals and drops dead code without
  // touching the public exports. Source maps are not published: they would be
  // the bulk of the package, and we do not ship `src/`, so declaration maps in
  // particular would only point at files that are not in the tarball.
  minify: true,
  clean: true,
  sourcemap: false,
  dts: {
    tsconfig: 'tsconfig.build.json',
    sourcemap: false,
  },
});

export default config;
