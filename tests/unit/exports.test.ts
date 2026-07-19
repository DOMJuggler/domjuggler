import { describe, expect, test } from 'vitest';
import * as core from '../../src/core/index.js';
import * as dom from '../../src/dom/index.js';
import * as domjuggler from '../../src/index.js';
import * as islands from '../../src/islands/index.js';

describe('public entry points', () => {
  test('export the planned surface', () => {
    expect(typeof core.signal).toBe('function');
    expect(typeof core.effect).toBe('function');
    expect(typeof dom.enhance).toBe('function');
    expect(typeof dom.text).toBe('function');
    expect(typeof islands.createIslandRuntime).toBe('function');
    expect(typeof domjuggler.signal).toBe('function');
    expect(typeof domjuggler.createIslandRuntime).toBe('function');
  });

  test('keep islands internals out of the public entry points', () => {
    expect('parseJsonAttribute' in islands).toBe(false);
    expect('collectIslands' in islands).toBe(false);
    expect('scheduleHydration' in islands).toBe(false);
    expect('parseJsonAttribute' in domjuggler).toBe(false);
    expect('collectIslands' in domjuggler).toBe(false);
    expect('scheduleHydration' in domjuggler).toBe(false);
  });

  test('signal setter updates the accessor value', () => {
    const [count, setCount] = core.signal(0);

    expect(count()).toBe(0);
    setCount((value) => value + 1);
    expect(count()).toBe(1);
  });

  test('enhance creates a disposable cleanup scope', () => {
    const calls: string[] = [];

    const cleanup = dom.enhance({} as ParentNode, () => {
      core.onCleanup(() => {
        calls.push('scope');
      });

      return () => {
        calls.push('setup');
      };
    });

    cleanup();

    expect(calls).toEqual(['setup', 'scope']);
  });

  test('direct Promise-returning owner callbacks are rejected by TypeScript', () => {
    // Compile-only assertions: this function is never called, while tsc
    // verifies each @ts-expect-error remains necessary.
    const assertTypes = (): void => {
      // @ts-expect-error effect callbacks are synchronous.
      core.effect(async () => {});

      // @ts-expect-error root owner context cannot cross await.
      core.root(async () => {});

      // @ts-expect-error enhance setup cannot return a Promise.
      dom.enhance({} as ParentNode, async () => {});

      // @ts-expect-error mount setup cannot return a Promise.
      dom.mount({} as ParentNode & { replaceChildren(): void }, async () => {});
    };

    expect(assertTypes).toBeTypeOf('function');
  });
});
