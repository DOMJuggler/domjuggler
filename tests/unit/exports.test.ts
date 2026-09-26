import { describe, expect, test } from 'vitest';
import * as core from '../../src/core/index.js';
import * as dom from '../../src/dom/index.js';
import * as domjuggler from '../../src/index.js';
import * as islands from '../../src/islands/index.js';

describe('public entry points', () => {
  test('exports the exact planned runtime surface', () => {
    expect(Object.keys(core).sort()).toEqual([
      'batch',
      'effect',
      'memo',
      'onCleanup',
      'root',
      'signal',
      'untrack',
    ]);
    expect(Object.keys(dom).sort()).toEqual([
      'attr',
      'classList',
      'each',
      'enhance',
      'mount',
      'on',
      'prop',
      'style',
      'text',
      'when',
    ]);
    expect(Object.keys(islands).sort()).toEqual(['createIslandRuntime']);
    expect(Object.keys(domjuggler).sort()).toEqual([
      'attr',
      'batch',
      'classList',
      'createIslandRuntime',
      'each',
      'effect',
      'enhance',
      'memo',
      'mount',
      'on',
      'onCleanup',
      'prop',
      'root',
      'signal',
      'style',
      'text',
      'untrack',
      'when',
    ]);
  });

  test('keep islands internals out of the public entry points', () => {
    expect('parseJsonAttribute' in islands).toBe(false);
    expect('collectIslands' in islands).toBe(false);
    expect('scheduleHydration' in islands).toBe(false);
    expect('parseJsonAttribute' in domjuggler).toBe(false);
    expect('collectIslands' in domjuggler).toBe(false);
    expect('scheduleHydration' in domjuggler).toBe(false);
  });

  test('island runtime exposes one discovery method', () => {
    const runtime = islands.createIslandRuntime({
      resolve: async () => ({ init: () => undefined }),
    });

    expect(Object.keys(runtime).sort()).toEqual([
      'destroy',
      'dispose',
      'hydrate',
      'scan',
    ]);
    expect('start' in runtime).toBe(false);
  });

  test('island module types accept only named init or a direct default function', () => {
    const assertTypes = (): void => {
      const named: islands.IslandModuleLike = {
        init: () => undefined,
      };
      const directDefault: islands.IslandModuleLike = {
        default: () => undefined,
      };

      const nestedDefault: islands.IslandModuleLike = {
        // @ts-expect-error default objects with init are not supported.
        default: { init: () => undefined },
      };

      void [named, directDefault, nestedDefault];
    };

    expect(assertTypes).toBeTypeOf('function');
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

  test('DomSetup covers callbacks with or without a returned cleanup', () => {
    const ownerManaged: dom.DomSetup<ParentNode> = (_root) => {};
    const withCleanup =
      (_root: ParentNode): core.Cleanup =>
      () => {};
    const setups: Array<dom.DomSetup<ParentNode>> = [ownerManaged, withCleanup];

    expect(setups).toHaveLength(2);
  });

  test('declared no-cleanup callbacks satisfy the public types', async () => {
    // Regression: a function *declaration* with no `return` infers `void`,
    // which a `Cleanup | undefined` return type rejects. Inline callbacks and
    // object-literal methods dodge this through contextual typing, so every
    // other assertion in this file passed while the documented island shape —
    // `export function init(element, props) {}` in its own module — did not
    // compile when supplied through `resolve`.
    //
    // Declaring these locally reproduces the defect exactly: the module
    // boundary is immaterial to TypeScript here, only declaration-vs-inline
    // inference is. What matters is that they are not written inline at the
    // point of use.
    function noCleanupInit(element: Element): void {
      element.setAttribute('data-ready', 'true');
    }

    function noCleanupSetup(root: ParentNode) {
      root.querySelector('p');
    }

    const asIslandInit: islands.IslandInit = noCleanupInit;
    const asDomSetup: dom.DomSetup<ParentNode> = noCleanupSetup;

    expect(asIslandInit).toBeTypeOf('function');
    expect(asDomSetup).toBeTypeOf('function');

    // Both supported module shapes must accept the same declared function.
    islands.createIslandRuntime({
      resolve: () => Promise.resolve({ default: noCleanupInit }),
    });

    const attributes = new Map<string, string>();
    const element = {
      getAttribute: (name: string) =>
        name === 'data-island' ? 'demo' : (attributes.get(name) ?? null),
      setAttribute: (name: string, value: string) => {
        attributes.set(name, value);
      },
    } as unknown as Element;

    const runtime = islands.createIslandRuntime({
      resolve: () => Promise.resolve({ init: noCleanupInit }),
    });

    // It has always worked at runtime; only the types rejected it.
    await runtime.hydrate(element);

    expect(attributes.get('data-ready')).toBe('true');

    runtime.destroy();
  });

  test('declared no-content builders satisfy the region types', () => {
    // The same defect class as the declared-init regression above, in the last
    // callback-return position. `DomContent` alone rejects a builder declared
    // with no `return` — it infers `void` — so the region operators accept
    // `DomContentResult`. Written inline at the call site these would compile
    // through contextual typing and assert nothing; keep them declared.
    function renderNothing() {}

    // Pinned to the real public parameter positions, so narrowing either
    // signature back to `DomContent` fails here and not only in user code.
    const whenRender: Parameters<typeof dom.when>[2] = renderNothing;
    const whenFallback: NonNullable<Parameters<typeof dom.when>[3]> =
      renderNothing;
    const eachRender: Parameters<typeof dom.each<number, number>>[3] =
      renderNothing;

    // Widening the return position must not loosen the content type itself:
    // `DomContent` still describes what a builder produces. Assigning a
    // builder's `void` result to it is a type error today, and the directive
    // expects exactly that error; if `DomContent` ever admits `void`, the
    // assignment becomes valid, the directive goes unused, and typechecking
    // fails.
    const content: dom.DomContent = null;
    // @ts-expect-error DomContent itself must not admit void.
    const voidContent: dom.DomContent = renderNothing();

    void voidContent;
    expect([whenRender, whenFallback, eachRender]).toHaveLength(3);
    expect(content).toBeNull();
  });

  test('direct Promise-returning lifecycle callbacks are rejected by TypeScript', () => {
    // Compile-only assertions: this function is never called, while tsc
    // verifies each @ts-expect-error remains necessary.
    const assertTypes = (): void => {
      // @ts-expect-error DomSetup describes a synchronous setup callback.
      const invalidSetup: dom.DomSetup<ParentNode> = async () => {};

      // @ts-expect-error effect callbacks are synchronous.
      core.effect(async () => {});

      // @ts-expect-error root owner context cannot cross await.
      core.root(async () => {});

      // @ts-expect-error enhance setup cannot return a Promise.
      dom.enhance({} as ParentNode, async () => {});

      // @ts-expect-error mount setup cannot return a Promise.
      dom.mount({} as ParentNode & { replaceChildren(): void }, async () => {});

      islands.createIslandRuntime({
        // @ts-expect-error island init is synchronous; resolve remains async.
        resolve: async () => ({ init: async () => undefined }),
      });

      // Admitting `void` must not also admit promises. Declared async functions
      // and explicit promise returns stay rejected in both callback positions.
      async function asyncInit(_element: Element): Promise<void> {}
      function promiseReturningInit(_element: Element): Promise<void> {
        return Promise.resolve();
      }
      async function asyncSetup(_root: ParentNode): Promise<void> {}

      // @ts-expect-error island init cannot be async.
      const invalidInit: islands.IslandInit = asyncInit;

      // @ts-expect-error island init cannot return a Promise.
      const invalidPromiseInit: islands.IslandInit = promiseReturningInit;

      // @ts-expect-error DomSetup cannot return a Promise.
      const invalidAsyncSetup: dom.DomSetup<ParentNode> = asyncSetup;

      async function asyncBuilder(): Promise<void> {}

      // @ts-expect-error a region builder cannot be async.
      const invalidWhenRender: Parameters<typeof dom.when>[2] = asyncBuilder;

      // @ts-expect-error a region builder cannot be async.
      const invalidEachRender: Parameters<typeof dom.each<number, number>>[3] =
        asyncBuilder;

      void invalidEachRender;
      void invalidWhenRender;
      void invalidInit;
      void invalidPromiseInit;
      void invalidAsyncSetup;
      void invalidSetup;
    };

    expect(assertTypes).toBeTypeOf('function');
  });

  test('concrete island props require a getProps validator', () => {
    interface CounterProps {
      count: number;
    }

    const assertTypes = (): void => {
      islands.createIslandRuntime<CounterProps>({
        getProps: () => ({ count: 1 }),
        resolve: async () => ({
          init(_element, props) {
            const count: number = props.count;
            console.log(count);
          },
        }),
      });

      // @ts-expect-error concrete props require an explicit validator/reader.
      islands.createIslandRuntime<CounterProps>({
        resolve: async () => ({ init: () => undefined }),
      });

      islands.createIslandRuntime({
        resolve: async () => ({
          init(_element, props) {
            const value: unknown = props;
            console.log(value);
          },
        }),
      });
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

  test('on infers native events and the listener this target', () => {
    const expectButtonTarget = (target: HTMLButtonElement): HTMLButtonElement =>
      target;

    const assertTypes = (
      button: HTMLButtonElement,
      input: HTMLInputElement,
      browserWindow: Window,
      browserDocument: Document,
      customTarget: EventTarget,
    ): void => {
      dom.on(button, 'click', function (event) {
        const mouseEvent: MouseEvent = event;
        console.log(expectButtonTarget(this), mouseEvent);
      });

      dom.on(input, 'keydown', (event) => {
        const keyboardEvent: KeyboardEvent = event;
        console.log(keyboardEvent);
      });

      dom.on(browserWindow, 'popstate', (event) => {
        const popStateEvent: PopStateEvent = event;
        console.log(popStateEvent);
      });

      dom.on(browserDocument, 'visibilitychange', (event) => {
        const documentEvent: Event = event;
        console.log(documentEvent);
      });

      dom.on(customTarget, 'ready', (event) => {
        const customEvent: Event = event;
        console.log(customEvent);
      });

      dom.on(button, 'app:ready', (event) => {
        const customEvent: Event = event;
        console.log(customEvent);
      });

      // @ts-expect-error click handlers receive MouseEvent, not KeyboardEvent.
      dom.on(button, 'click', (_event: KeyboardEvent) => {});
    };

    expect(assertTypes).toBeTypeOf('function');
  });
});
