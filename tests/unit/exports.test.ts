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

  test('prop rejects bare callables and keeps non-function members static', () => {
    // Compile-only assertions, as above. The runtime invokes every directly
    // passed function as an accessor, so callable members require the
    // () => handler form while non-function members of the same union (null)
    // stay directly assignable.
    interface Widget {
      // biome-ignore lint/complexity/noBannedTypes: the broad Function shape is exactly what this regression guards.
      broad: Function | null;
      onSelect: ((value: string) => void) | null;
    }

    const assertTypes = (widget: Widget, button: HTMLButtonElement): void => {
      const handler = (value: string): void => {
        console.log(value);
      };

      // Allowed: static non-function member, accessor wrappers.
      dom.prop(widget, 'onSelect', null);
      dom.prop(widget, 'onSelect', () => handler);
      dom.prop(widget, 'broad', null);
      dom.prop(widget, 'broad', () => handler);
      dom.prop(button, 'onclick', null);

      // @ts-expect-error a bare typed callback must use the accessor form.
      dom.prop(widget, 'onSelect', handler);

      // @ts-expect-error a bare handler on a broad Function property must use the accessor form.
      dom.prop(widget, 'broad', (value: number) => value);

      // @ts-expect-error a bare DOM event handler must use the accessor form.
      dom.prop(button, 'onclick', (event: MouseEvent) => {
        console.log(event.type);
      });
    };

    expect(assertTypes).toBeTypeOf('function');
  });
});
