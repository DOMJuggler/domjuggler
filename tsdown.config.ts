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
  clean: true,
  sourcemap: true,
  dts: {
    tsconfig: 'tsconfig.build.json',
    sourcemap: true,
  },
});

export default config;
