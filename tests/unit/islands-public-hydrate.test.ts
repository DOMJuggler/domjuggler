import { describe, expect, test } from 'vitest';
import { createIslandRuntime } from '../../src/islands/index.js';
import type { IslandModule } from '../../src/islands/types.js';

// Minimal stand-in for a host element. A generation started by direct
// hydrate() is not placement-guarded, so these cases need no real DOM.
function islandElement(): Element {
  return {
    getAttribute(name: string): string | null {
      return name === 'data-island' ? 'demo' : null;
    },
  } as Element;
}

function countingRuntime(): {
  initCalls: () => number;
  runtime: ReturnType<typeof createIslandRuntime>;
} {
  let calls = 0;
  const init = (): void => {
    calls += 1;
  };

  return {
    initCalls: () => calls,
    runtime: createIslandRuntime({
      resolve: async () => ({ init }) as unknown as IslandModule,
    }),
  };
}

// The runtime's internal hydrate takes (element, token?, placement?). Only the
// element is public, and TypeScript enforces that — so these tests reach the
// boundary the way plain JavaScript would, through an untyped alias.
function untypedHydrate(
  runtime: ReturnType<typeof createIslandRuntime>,
): (...args: unknown[]) => Promise<void> {
  return runtime.hydrate as (...args: unknown[]) => Promise<void>;
}

describe('public hydrate() argument boundary', () => {
  test('an extra argument from an untyped caller does not suppress hydration', async () => {
    const { initCalls, runtime } = countingRuntime();

    // Passed straight through, this number would land on the internal `token`
    // parameter. No generation carries that token, so the guard would return
    // early and the call would resolve without ever hydrating.
    await untypedHydrate(runtime)(islandElement(), 7);

    expect(initCalls()).toBe(1);
  });

  test('a fabricated placement cannot cancel hydration', async () => {
    const { initCalls, runtime } = countingRuntime();

    // Passed through, this would reach the internal `placement` parameter. The
    // element is not connected and the root disowns it, so the placement guard
    // would report the host as gone and cancel before init() — silently, since
    // cancellation is not a failure. Direct hydrate() is caller-owned and has
    // no placement rule at all, so the only correct outcome is hydration.
    await untypedHydrate(runtime)(islandElement(), undefined, {
      allowDetached: false,
      root: { contains: () => false },
    });

    expect(initCalls()).toBe(1);
  });

  test('the wrapper leaves ordinary hydration intact', async () => {
    const { initCalls, runtime } = countingRuntime();

    await runtime.hydrate(islandElement());

    expect(initCalls()).toBe(1);
  });
});
