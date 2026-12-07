import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const fromHere = (path: string): string =>
  fileURLToPath(new URL(path, import.meta.url));

// Serves (`examples:dev`) and builds (`examples:build`) the example pages.
// Examples import the public package specifiers (`domjuggler`,
// `domjuggler/core`, ...) and these aliases resolve them to the library source,
// so the examples both run with live reload and exercise the real public API
// surface.
export default defineConfig({
  root: fromHere('.'),
  // Relative asset URLs plus relative page links keep the built examples
  // working when hosted below a path prefix, not only at the site root.
  base: './',
  build: {
    rollupOptions: {
      input: {
        index: fromHere('index.html'),
        enhanceBasic: fromHere('enhance-basic/index.html'),
        mountBasic: fromHere('mount-basic/index.html'),
        dynamicList: fromHere('dynamic-list/index.html'),
        reactiveBindings: fromHere('reactive-bindings/index.html'),
        asyncData: fromHere('async-data/index.html'),
        hybridNavigation: fromHere('hybrid-navigation/index.html'),
        islandsBasic: fromHere('islands-basic/index.html'),
        multiEntry: fromHere('multi-entry-shared-state/index.html'),
      },
    },
  },
  resolve: {
    alias: [
      { find: /^domjuggler$/, replacement: fromHere('../src/index.ts') },
      {
        find: /^domjuggler\/core$/,
        replacement: fromHere('../src/core/index.ts'),
      },
      {
        find: /^domjuggler\/dom$/,
        replacement: fromHere('../src/dom/index.ts'),
      },
      {
        find: /^domjuggler\/islands$/,
        replacement: fromHere('../src/islands/index.ts'),
      },
    ],
  },
});
