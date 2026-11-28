import { createIslandRuntime, type IslandModule } from 'domjuggler/islands';

// A static resolver map keeps Vite's dynamic-import analysis happy and mirrors
// how a real site would map island names to built chunks.
const modules = new Map<string, () => Promise<IslandModule>>([
  ['counter', () => import('./islands/counter.ts')],
  ['flaky', () => import('./islands/flaky.ts')],
  // A separate module so the `visible` island's network fetch is genuinely
  // deferred until scroll — reusing `counter` would just hit the module cache.
  ['lazy-panel', () => import('./islands/lazy-panel.ts')],
]);

const logList = document.querySelector('[data-island-log]');

// Lifecycle events are appended to a visible log region (role="log",
// aria-live="polite" in the markup) so failures are surfaced on the page, not
// only in the console.
function report(message: string): void {
  if (!logList) {
    return;
  }

  const item = document.createElement('li');
  item.textContent = message;
  logList.append(item);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const runtime = createIslandRuntime({
  // Islands marked data-manual opt out of scanning; the flaky island below is
  // hydrated explicitly so its designed first failure only happens on demand.
  selector: '[data-island]:not([data-manual])',
  // Bound idle waiting and begin visible hydration shortly before the element
  // reaches the viewport.
  idleTimeout: 2000,
  visibleRootMargin: '200px 0px',
  resolve: (name) => {
    const load = modules.get(name);
    if (!load) {
      throw new Error(`Unknown island: ${name}`);
    }
    return load();
  },
  onError: (error, _element, name) => {
    report(`Island "${name ?? 'unknown'}" failed: ${describeError(error)}`);
    console.error(`Island "${name}" failed to activate`, error);
  },
});

// scan() discovers the document's islands and activates each when its strategy
// fires. The returned cleanup disposes exactly the generations this scan
// observed or created.
let disposeScan: (() => void) | null = runtime.scan(document);
report('Scanned the page; every non-manual island is scheduled.');

const disposeButton = document.querySelector('[data-dispose]');
const rescanButton = document.querySelector('[data-rescan]');
const flakyButton = document.querySelector('[data-hydrate-flaky]');
const flakyIsland = document.querySelector('[data-island="flaky"]');

// Page-shell wiring: this script owns the whole page lifetime, so plain
// addEventListener (with no cleanup) is appropriate here.
disposeButton?.addEventListener('click', () => {
  if (!disposeScan) {
    report('Nothing to dispose — re-scan first.');
    return;
  }

  disposeScan();
  disposeScan = null;
  report(
    'Disposed every island from the last scan. Enhanced markup stays in ' +
      'place but is inert; counters stop responding and their buttons ' +
      'disable again.',
  );
});

rescanButton?.addEventListener('click', () => {
  disposeScan?.();
  disposeScan = runtime.scan(document);
  report('Re-scanned: islands hydrate again as fresh generations.');
});

// The flaky island is excluded from the scan selector, so this hydrate() starts
// its own generation: the failure rejects here and never reaches onError, and
// the page reports it itself. (A hydrate() that activates or joins a scan-owned
// generation reports through onError as well.) A failed attempt is not tracked,
// so pressing the button again simply retries.
flakyButton?.addEventListener('click', () => {
  if (!flakyIsland) {
    return;
  }

  runtime.hydrate(flakyIsland).then(
    () => {
      report('Flaky island hydrated.');
    },
    (error: unknown) => {
      report(
        `Direct hydrate failed: ${describeError(error)} ` +
          'Press the button again to retry.',
      );
    },
  );
});
