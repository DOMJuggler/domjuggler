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
    // Compile-only: this body never runs. `npm run typecheck` checks it,
    // including each `@ts-expect-error` directive; the expect below only keeps
    // the test non-empty. Later tests in this file use the same pattern.
    const assertTypes = (): void => {
      const named: islands.IslandModuleLike = {
        init: () => undefined,
      };
      const directDefault: islands.IslandModuleLike = {
        default: () => undefined,
      };
      const bothShapes: islands.IslandModuleLike = {
        default: () => undefined,
        init: () => undefined,
      };

      const nestedDefault: islands.IslandModuleLike = {
        // @ts-expect-error default objects with init are not supported.
        default: { init: () => undefined },
      };

      // A variable, not a fresh literal, so the check is structural, as for
      // the namespace an import() resolves to.
      const helperBesideDefault = {
        default: (element: Element) => {
          element.setAttribute('data-ready', '');
        },
        init: (database: { connect(): void }) => database.connect(),
      };
      // @ts-expect-error the named init runs first, so it must be an init function too.
      const conflicting: islands.IslandModuleLike = helperBesideDefault;

      void [named, directDefault, bothShapes, nestedDefault, conflicting];
    };

    expect(assertTypes).toBeTypeOf('function');
  });

  test('signal setter updates the accessor value', () => {
    const [count, setCount] = core.signal(0);

    expect(count()).toBe(0);
    setCount((value) => value + 1);
    expect(count()).toBe(1);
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

    void [whenRender, whenFallback, eachRender, content, voidContent];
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

      const ready = Math.random() > 0.5;
      const asyncWork = async (): Promise<void> => {};

      // Promise unions must be rejected too, not only bare Promises.
      // @ts-expect-error Promise | undefined union is rejected by effect().
      core.effect(() => (ready ? asyncWork() : undefined));

      // @ts-expect-error Promise | undefined union is rejected by root().
      core.root(() => (ready ? asyncWork() : undefined));

      // @ts-expect-error Promise | undefined union is rejected by enhance().
      dom.enhance({} as ParentNode, () => (ready ? asyncWork() : undefined));

      // @ts-expect-error Promise | undefined union is rejected by mount().
      dom.mount({} as ParentNode & { replaceChildren(): void }, () =>
        ready ? asyncWork() : undefined,
      );

      // Non-Promise returns — including `any` (JSON.parse), `never`, `unknown`,
      // and optional cleanups — must remain accepted.
      core.effect(() => JSON.parse('1'));
      core.effect((): never => {
        throw new Error('never');
      });
      core.effect((): unknown => 1);
      core.effect(() => (ready ? () => {} : undefined));
      core.root(() => JSON.parse('1'));
      core.root((): unknown => 1);
      dom.enhance({} as ParentNode, () => JSON.parse('1'));
      dom.enhance({} as ParentNode, () => (ready ? () => {} : undefined));
      dom.mount({} as ParentNode & { replaceChildren(): void }, () =>
        JSON.parse('1'),
      );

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
            void count;
          },
        }),
      });

      // @ts-expect-error concrete props require an explicit validator/reader.
      islands.createIslandRuntime<CounterProps>({
        resolve: async () => ({ init: () => undefined }),
      });

      // The optional options admit an explicit `undefined` (see the next
      // test); this member must not, or a concrete props type could be
      // satisfied without any reader at all.
      islands.createIslandRuntime<CounterProps>({
        // @ts-expect-error a concrete props type needs a reader, not undefined.
        getProps: undefined,
        resolve: async () => ({ init: () => undefined }),
      });

      islands.createIslandRuntime({
        resolve: async () => ({
          init(_element, props) {
            const value: unknown = props;
            void value;
          },
        }),
      });
    };

    expect(assertTypes).toBeTypeOf('function');
  });

  test('optional options accept an explicit undefined', () => {
    // Compile-only, as above. This repository compiles with
    // `exactOptionalPropertyTypes`, under which a member declared `name?: T`
    // rejects an explicit `undefined`. The runtime treats `undefined` as
    // omitted, so forwarding optional configuration has to type-check too.
    const assertTypes = (
      settings: { idle?: number; margin?: string },
      parent: Node,
      anchor: Node | undefined,
    ): void => {
      islands.createIslandRuntime({
        getMediaQuery: undefined,
        getName: undefined,
        getProps: undefined,
        getStrategy: undefined,
        idleTimeout: settings.idle,
        onError: undefined,
        resolve: async () => ({ init: () => undefined }),
        selector: undefined,
        visibleRootMargin: settings.margin,
      });

      dom.when(parent, true, () => null, undefined, { before: anchor });
      dom.each(
        parent,
        [1],
        (item) => item,
        () => null,
        { before: anchor },
      );
    };

    expect(assertTypes).toBeTypeOf('function');
  });

  test('generic wrappers keep the synchronous check through the public parameter types', () => {
    // Compile-only, as above. docs/typescript.md (Generic Wrappers) documents
    // both halves: a wrapper typed with a plain generic callback is rejected,
    // while one typed with the library's own parameter type compiles and still
    // rejects async callbacks. If the first directive ever goes unused, the
    // limitation is gone and that section needs rewriting.
    const assertTypes = (element: HTMLElement): void => {
      function plainWrapper<T>(fn: (dispose: core.Cleanup) => T): T {
        // @ts-expect-error a bare type parameter defers the synchronous check.
        return core.root(fn);
      }

      function withRoot<T>(fn: Parameters<typeof core.root<T>>[0]): T {
        return core.root<T>(fn);
      }

      function track<R>(
        fn: Parameters<typeof core.effect<R>>[0],
      ): core.Cleanup {
        return core.effect<R>(fn);
      }

      function enhanceWith<R>(
        setup: Parameters<typeof dom.enhance<HTMLElement, R>>[1],
      ): core.Cleanup {
        return dom.enhance<HTMLElement, R>(element, setup);
      }

      function mountWith<R>(
        setup: Parameters<typeof dom.mount<HTMLElement, R>>[1],
      ): core.Cleanup {
        return dom.mount<HTMLElement, R>(element, setup);
      }

      const answer: number = withRoot(() => 42);
      track(() => undefined);
      enhanceWith(() => () => {});
      mountWith(() => {});

      // @ts-expect-error async root callbacks are still rejected.
      withRoot(async () => 42);

      // @ts-expect-error async effect bodies are still rejected.
      track(async () => {});

      // @ts-expect-error async enhance setups are still rejected.
      enhanceWith(async () => {});

      // @ts-expect-error async mount setups are still rejected.
      mountWith(async () => {});

      void [plainWrapper, answer];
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
      // Every function has a `name`, so this shape is one a function fits.
      config: { name: string };
      onSelect: ((value: string) => void) | null;
      state: 'idle' | 'ready';
    }

    const assertTypes = (widget: Widget, button: HTMLButtonElement): void => {
      const handler = (value: string): void => {
        void value;
      };

      // Allowed: static non-function member, accessor wrappers.
      dom.prop(widget, 'onSelect', null);
      dom.prop(widget, 'onSelect', () => handler);
      dom.prop(widget, 'broad', null);
      dom.prop(widget, 'broad', () => handler);
      dom.prop(button, 'onclick', null);
      dom.prop(widget, 'config', { name: 'grid' });
      dom.prop(widget, 'config', () => ({ name: 'list' }));

      // Allowed: a literal-returning accessor keeps its literal type. This
      // regressed once, when the binding type was split into a union.
      dom.prop(button, 'type', () => 'button');
      dom.prop(widget, 'state', () => 'ready');

      // @ts-expect-error a bare typed callback must use the accessor form.
      dom.prop(widget, 'onSelect', handler);

      // @ts-expect-error a bare handler on a broad Function property must use the accessor form.
      dom.prop(widget, 'broad', (value: number) => value);

      // @ts-expect-error a bare DOM event handler must use the accessor form.
      dom.prop(button, 'onclick', (event: MouseEvent) => {
        void event;
      });

      // @ts-expect-error a function never passes as an object value with a required property, so it must return the property's type.
      dom.prop(widget, 'config', () => 1);
    };

    expect(assertTypes).toBeTypeOf('function');
  });

  test('signal setters reject bare callables and keep non-function values direct', () => {
    // Compile-only, and the same rule as prop(): the runtime calls every
    // directly passed function as the updater, so a function value arrives
    // wrapped. The generic directive pins docs/typescript.md (Generic
    // Wrappers): if it ever goes unused, that section needs rewriting.
    // biome-ignore lint/complexity/noBannedTypes: the broad Function shape is exactly what this regression guards.
    type Broad = Function | null;

    const assertTypes = (): void => {
      const handler = (): void => {};
      const format = (n: number): string => `#${n}`;
      const [, setCount] = core.signal(0);
      const [, setHandler] = core.signal<(() => void) | null>(null);
      const [, setFormat] = core.signal<(n: number) => string>(format);
      const [, setBroad] = core.signal<Broad>(null);
      // Every function has a `name`, so this shape is one a function fits.
      const [, setUser] = core.signal({ name: 'Ada' });

      // Allowed: plain values, updaters, and wrapped function values.
      setCount(1);
      setCount((n) => n + 1);
      setHandler(null);
      setHandler(() => handler);
      setFormat(() => format);
      setBroad(() => handler);
      setUser({ name: 'Grace' });
      setUser((user) => ({ name: user.name.toUpperCase() }));

      // @ts-expect-error a bare callback would run as the updater, not be stored.
      setHandler(handler);

      // @ts-expect-error a bare formatter would run as the updater, not be stored.
      setFormat(format);

      // @ts-expect-error a bare value on a broad Function signal must be wrapped too.
      setBroad(handler);

      // @ts-expect-error a function never passes as an object value with a required property, so an updater must return the signal's type.
      setUser((user) => user.name.toUpperCase());

      function reset<T extends number>(set: core.Setter<T>, value: T): T {
        // @ts-expect-error a type parameter defers the check, even under a constraint.
        set(value);
        return set(() => value);
      }

      void reset;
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
        void [expectButtonTarget(this), mouseEvent];
        // @ts-expect-error `this` is the button, which has no `files`.
        void this.files;
      });

      dom.on(input, 'keydown', (event) => {
        const keyboardEvent: KeyboardEvent = event;
        void keyboardEvent;
      });

      dom.on(browserWindow, 'popstate', (event) => {
        const popStateEvent: PopStateEvent = event;
        void popStateEvent;
      });

      dom.on(browserDocument, 'visibilitychange', (event) => {
        const documentEvent: Event = event;
        void documentEvent;
      });

      dom.on(customTarget, 'ready', (event) => {
        const customEvent: Event = event;
        void customEvent;
      });

      dom.on(button, 'app:ready', (event) => {
        const customEvent: Event = event;
        void customEvent;
      });

      // @ts-expect-error click handlers receive MouseEvent, not KeyboardEvent.
      dom.on(button, 'click', (_event: KeyboardEvent) => {});
    };

    expect(assertTypes).toBeTypeOf('function');
  });
});
