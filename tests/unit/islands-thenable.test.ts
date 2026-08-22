import { runInNewContext } from 'node:vm';
import { describe, expect, test } from 'vitest';
import { createIslandRuntime } from '../../src/islands/index.js';
import type { IslandModule } from '../../src/islands/types.js';

function islandElement(): Element {
  return {
    getAttribute(name: string): string | null {
      return name === 'data-island' ? 'demo' : null;
    },
  } as Element;
}

function runtimeWithInit(init: () => unknown) {
  return createIslandRuntime({
    resolve: async () => ({ init }) as unknown as IslandModule,
  });
}

describe('island synchronous init contract', () => {
  test('observes a custom thenable rejection before rejecting hydration', async () => {
    let thenCalls = 0;
    const runtime = runtimeWithInit(() => ({
      // biome-ignore lint/suspicious/noThenProperty: This fixture intentionally models a thenable.
      then(_resolve: (value: unknown) => void, reject: (error: Error) => void) {
        thenCalls += 1;
        reject(new Error('custom rejection'));
      },
    }));

    await expect(runtime.hydrate(islandElement())).rejects.toThrow(
      'init() must be synchronous and must not return a PromiseLike value',
    );
    expect(thenCalls).toBe(1);
  });

  test('rejects a callable thenable instead of storing it as cleanup', async () => {
    let cleanupCalls = 0;
    let thenCalls = 0;
    const callableThenable = Object.assign(
      () => {
        cleanupCalls += 1;
      },
      {
        // biome-ignore lint/suspicious/noThenProperty: This fixture intentionally models a callable thenable.
        then(
          _resolve: (value: unknown) => void,
          reject: (error: Error) => void,
        ) {
          thenCalls += 1;
          reject(new Error('callable rejection'));
        },
      },
    );
    const runtime = runtimeWithInit(() => callableThenable);

    await expect(runtime.hydrate(islandElement())).rejects.toThrow(
      'init() must be synchronous and must not return a PromiseLike value',
    );
    runtime.destroy();

    expect(thenCalls).toBe(1);
    expect(cleanupCalls).toBe(0);
  });

  test('observes a rejected Promise created in another realm', async () => {
    let foreignPromise: unknown;
    const runtime = runtimeWithInit(() => {
      foreignPromise = runInNewContext(
        'Promise.reject(new Error("foreign rejection"))',
      );
      return foreignPromise;
    });

    await expect(runtime.hydrate(islandElement())).rejects.toThrow(
      'init() must be synchronous and must not return a PromiseLike value',
    );
    expect(foreignPromise).not.toBeInstanceOf(Promise);
  });
});
