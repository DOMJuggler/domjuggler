import { describe, expect, test } from 'vitest';
import { createIslandRuntime } from '../../src/islands/index.js';
import { gc, isCollected } from './gc.js';

// Heap-retention guard for the islands runtime: a failed or no-op hydration must
// not pin its element in the runtime's internal `tokens` map. Like the other
// retention probes it runs in Node with --expose-gc (wired into the unit
// project's fork in vitest.config.ts), where collection is
// deterministic — the browser harness retains test objects too aggressively for
// a reliable WeakRef check. The failure path only reads getAttribute, so a fake
// element is enough; no DOM environment is needed.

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
