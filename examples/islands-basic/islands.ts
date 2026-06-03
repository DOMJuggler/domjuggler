import { createIslandRuntime, type IslandModule } from 'domjuggler/islands';

// A static resolver map keeps Vite's dynamic-import analysis happy and mirrors
// how a real site would map island names to built chunks.
const modules: Record<string, () => Promise<IslandModule>> = {
  counter: () => import('./islands/counter.ts'),
  // A separate module so the `visible` island's network fetch is genuinely
  // deferred until scroll — reusing `counter` would just hit the module cache.
  'lazy-panel': () => import('./islands/lazy-panel.ts'),
};

const runtime = createIslandRuntime({
  resolve: (name) => {
    const load = modules[name];
    if (!load) {
      throw new Error(`Unknown island: ${name}`);
    }
    return load();
  },
  onError: (error, _element, name) => {
    console.error(`Island "${name}" failed to activate`, error);
  },
});

// start() scans the document and activates each island when its strategy fires.
runtime.start(document);
