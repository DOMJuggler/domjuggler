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
  // touching the public exports; sourcemaps below keep it debuggable.
  minify: true,
  clean: true,
  sourcemap: true,
  dts: {
    tsconfig: 'tsconfig.build.json',
    sourcemap: true,
  },
});

export default config;
