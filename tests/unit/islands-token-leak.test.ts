import { describe, expect, test } from 'vitest';
import { createIslandRuntime } from '../../src/islands/index.js';

// Heap-retention guard for the islands runtime: a failed or no-op hydration must
// not pin its element in the runtime's internal `tokens` map. Unlike the other
// leak tests this one is a GC probe, so it runs in Node with --expose-gc (wired
// into the unit project's fork in vitest.config.ts) where collection is
// deterministic — the browser harness retains test objects too aggressively for
// a reliable WeakRef check. The failure path only reads getAttribute, so a fake
// element is enough; no DOM environment is needed.

const gc = (globalThis as { gc?: () => void }).gc;

// Resolves true once `ref`'s target has been collected. The leading await lets
// the job that created the WeakRef finish first — V8 keeps recently referenced
// objects alive within a turn — before each forced collection.
async function isCollected(ref: WeakRef<object>): Promise<boolean> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
    gc?.();

    if (ref.deref() === undefined) {
      return true;
    }
  }

  return false;
}

describe('islands token retention', () => {
  test.skipIf(typeof gc !== 'function')(
    'a failed hydration retains no reference to its element',
    async () => {
      // The runtime stays referenced for the whole check, so the only place a
      // retained element could hide is its internal `tokens` map. With the leak
      // that map pins the element; the fix reclaims the token once a hydration
      // settles without succeeding.
      const runtime = createIslandRuntime({
        onError: () => {},
        resolve: async () => {
          throw new Error('resolve failed');
        },
      });

      // Hold only a WeakRef past this scope — the element object lives nowhere
      // on the test's own stack afterwards.
      const ref = await (async () => {
        const element = {
          getAttribute: () => 'demo',
        } as unknown as Element;

        await runtime.hydrate(element).catch(() => {});

        return new WeakRef(element);
      })();

      expect(await isCollected(ref)).toBe(true);

      // Touch the runtime after the check so it cannot be collected early, which
      // would make `tokens` retention unobservable.
      expect(typeof runtime.destroy).toBe('function');
    },
  );
});
