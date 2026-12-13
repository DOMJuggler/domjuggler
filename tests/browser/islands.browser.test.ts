import { afterEach, describe, expect, test } from 'vitest';
import { effect, onCleanup, signal } from '../../src/core/index.js';
import { mount } from '../../src/dom/index.js';
import {
  createIslandRuntime,
  type IslandModuleLike,
} from '../../src/islands/index.js';
import { setBody } from './helpers.js';

// Polls until `predicate` is true or the timeout elapses. Used because
// scheduled hydration resolves across microtasks, idle callbacks, observers,
// and media-query events rather than on a single predictable turn.
async function waitFor(
  predicate: () => boolean,
  timeout = 1000,
): Promise<void> {
  const start = Date.now();

  while (!predicate()) {
    if (Date.now() - start > timeout) {
      throw new Error('waitFor timed out');
    }

    await new Promise((resolve) => {
      window.setTimeout(resolve, 10);
    });
  }
}

// Lets pending microtasks and a macrotask drain so we can assert that
// something did NOT happen.
function settle(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 30);
  });
}

// Narrows the first reported value to an Error for message assertions.
function firstError(errors: unknown[]): Error {
  const [first] = errors;

  if (!(first instanceof Error)) {
    throw new Error('Expected an Error to have been reported.');
  }

  return first;
}

// Returns the fixture element matching `selector`, failing the test when the
// markup lacks it.
function getElement(selector: string): Element {
  const element = document.querySelector(selector);

  if (!element) {
    throw new Error(`Expected an element matching ${selector}.`);
  }

  return element;
}

// A controllable matchMedia stub. Lets a test register the runtime's change
// listener, fire it, and observe add/remove calls to prove listener cleanup.
interface FakeMediaQueryList {
  added: number;
  removed: number;
  handler: ((event: { matches: boolean }) => void) | null;
  matches: boolean;
}

function installFakeMatchMedia(initialMatches: boolean): {
  state: FakeMediaQueryList;
  restore: () => void;
} {
  const state: FakeMediaQueryList = {
    added: 0,
    removed: 0,
    handler: null,
    matches: initialMatches,
  };

  const mql = {
    get matches() {
      return state.matches;
    },
    media: '(stub)',
    addEventListener: (
      type: string,
      handler: (event: { matches: boolean }) => void,
    ) => {
      if (type === 'change') {
        state.added += 1;
        state.handler = handler;
      }
    },
    removeEventListener: (
      type: string,
      handler: (event: { matches: boolean }) => void,
    ) => {
      if (type === 'change' && handler === state.handler) {
        state.removed += 1;
        state.handler = null;
      }
    },
  };

  const original = globalThis.matchMedia;
  globalThis.matchMedia = (() =>
    mql) as unknown as typeof globalThis.matchMedia;

  return {
    state,
    restore: () => {
      globalThis.matchMedia = original;
    },
  };
}

// A matchMedia stub that tracks every registered change listener. Reentrant
// scheduling can briefly create more than one platform schedule, so a
// single-handler stub cannot prove that the stale one was cancelled.
function installTrackedMatchMedia(): {
  listeners: Set<(event: { matches: boolean }) => void>;
  restore: () => void;
} {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const mql = {
    matches: false,
    media: '(stub)',
    addEventListener: (
      type: string,
      handler: (event: { matches: boolean }) => void,
    ) => {
      if (type === 'change') {
        listeners.add(handler);
      }
    },
    removeEventListener: (
      type: string,
      handler: (event: { matches: boolean }) => void,
    ) => {
      if (type === 'change') {
        listeners.delete(handler);
      }
    },
  };
  const original = globalThis.matchMedia;
  globalThis.matchMedia = (() =>
    mql) as unknown as typeof globalThis.matchMedia;

  return {
    listeners,
    restore: () => {
      globalThis.matchMedia = original;
    },
  };
}

afterEach(() => {
  window.scrollTo(0, 0);
  document.body.replaceChildren();
});

describe('islands error reporting', () => {
  test('reports a missing island name without calling resolve', async () => {
    setBody('<div data-island></div>');

    const errors: Array<{ error: unknown; name: string | null }> = [];
    let resolveCalls = 0;

    const runtime = createIslandRuntime({
      onError: (error, _element, name) => {
        errors.push({ error, name });
      },
      resolve: async () => {
        resolveCalls += 1;

        return {
          init() {},
        };
      },
    });

    runtime.scan(document);

    await waitFor(() => errors.length > 0);

    expect(errors[0]).toMatchObject({
      error: { message: 'Island element is missing a non-empty name.' },
      name: null,
    });
    expect(resolveCalls).toBe(0);

    runtime.destroy();
  });

  test('reports a resolved module without a supported init function', async () => {
    setBody('<div data-island="demo"></div>');

    const errors: unknown[] = [];

    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => ({}) as never,
    });

    runtime.scan(document);

    await waitFor(() => errors.length > 0);

    expect(firstError(errors).message).toBe(
      'Island module "demo" does not export a supported init function.',
    );

    runtime.destroy();
  });

  test('routes an invalid init cleanup to onError and permits retry', async () => {
    setBody('<div data-island="demo"></div>');

    const errors: unknown[] = [];
    let initCalls = 0;
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => ({
        init() {
          initCalls += 1;
          return {} as never;
        },
      }),
    });

    runtime.scan(document);
    await waitFor(() => errors.length === 1);

    expect(firstError(errors).message).toBe(
      'Island "demo" init() must return a cleanup function, null, or undefined.',
    );

    runtime.scan(document);
    await waitFor(() => errors.length === 2);

    expect(initCalls).toBe(2);
    expect(() => runtime.destroy()).not.toThrow();
  });

  test('routes a rejected resolve to onError with element and name', async () => {
    setBody('<div data-island="demo"></div>');

    const errors: Array<{
      error: unknown;
      element: Element;
      name: string | null;
    }> = [];

    const runtime = createIslandRuntime({
      onError: (error, element, name) => {
        errors.push({ error, element, name });
      },
      resolve: async () => {
        throw new Error('resolve failed');
      },
    });

    runtime.scan(document);

    await waitFor(() => errors.length > 0);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      error: { message: 'resolve failed' },
      name: 'demo',
    });
    expect(errors[0]?.element).toBe(getElement('[data-island="demo"]'));

    runtime.destroy();
  });

  test('routes a thrown init to onError', async () => {
    setBody('<div data-island="demo"></div>');

    const errors: unknown[] = [];

    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => ({
        init() {
          throw new Error('init failed');
        },
      }),
    });

    runtime.scan(document);

    await waitFor(() => errors.length > 0);

    expect(firstError(errors).message).toBe('init failed');

    runtime.destroy();
  });

  test('routes a throwing getProps to onError, with the name still resolved', async () => {
    setBody('<div data-island="demo"></div>');

    const errors: Array<{ error: unknown; name: string | null }> = [];
    let initCalls = 0;

    const runtime = createIslandRuntime({
      getProps: () => {
        throw new Error('getProps failed');
      },
      onError: (error, _element, name) => {
        errors.push({ error, name });
      },
      resolve: async () => ({
        init() {
          initCalls += 1;
        },
      }),
    });

    runtime.scan(document);

    await waitFor(() => errors.length > 0);

    expect(errors[0]).toMatchObject({
      error: { message: 'getProps failed' },
      name: 'demo',
    });
    expect(initCalls).toBe(0);

    runtime.destroy();
  });

  test('routes a throwing getName to onError with a null name', async () => {
    setBody('<div data-island="demo"></div>');

    const errors: Array<{ error: unknown; name: string | null }> = [];

    const runtime = createIslandRuntime({
      getName: () => {
        throw new Error('getName failed');
      },
      onError: (error, _element, name) => {
        errors.push({ error, name });
      },
      resolve: async () => ({
        init() {},
      }),
    });

    runtime.scan(document);

    await waitFor(() => errors.length > 0);

    expect(errors[0]).toMatchObject({
      error: { message: 'getName failed' },
      name: null,
    });

    runtime.destroy();
  });

  test('routes a throwing getStrategy to onError synchronously during scan', async () => {
    setBody('<div data-island="demo"></div>');

    const errors: unknown[] = [];

    const runtime = createIslandRuntime({
      getStrategy: () => {
        throw new Error('getStrategy failed');
      },
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => ({
        init() {},
      }),
    });

    // getStrategy is read synchronously while scheduling, so the failure is
    // reported during scan() rather than on a later turn.
    runtime.scan(document);

    expect(errors).toHaveLength(1);
    expect(firstError(errors).message).toBe('getStrategy failed');

    runtime.destroy();
  });

  test('direct hydrate rejects for a missing name without invoking onError or resolve', async () => {
    setBody('<div data-island></div>');

    const element = getElement('[data-island]');

    let onErrorCalls = 0;
    let resolveCalls = 0;

    const runtime = createIslandRuntime({
      onError: () => {
        onErrorCalls += 1;
      },
      resolve: async () => {
        resolveCalls += 1;

        return {
          init() {},
        };
      },
    });

    await expect(runtime.hydrate(element)).rejects.toThrow(
      'Island element is missing a non-empty name.',
    );

    await settle();

    expect(onErrorCalls).toBe(0);
    expect(resolveCalls).toBe(0);

    runtime.destroy();
  });

  test('direct hydrate rejects to the caller without invoking onError', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let onErrorCalls = 0;

    const runtime = createIslandRuntime({
      onError: () => {
        onErrorCalls += 1;
      },
      resolve: async () => {
        throw new Error('resolve failed');
      },
    });

    await expect(runtime.hydrate(element)).rejects.toThrow('resolve failed');

    // Give any stray asynchronous reporting a chance to fire.
    await settle();

    expect(onErrorCalls).toBe(0);

    runtime.destroy();
  });

  test('direct hydrate rejects for a module without init and does not invoke onError', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let onErrorCalls = 0;

    const runtime = createIslandRuntime({
      onError: () => {
        onErrorCalls += 1;
      },
      resolve: async () => ({}) as never,
    });

    await expect(runtime.hydrate(element)).rejects.toThrow(
      'Island module "demo" does not export a supported init function.',
    );

    await settle();

    expect(onErrorCalls).toBe(0);

    runtime.destroy();
  });

  test('direct hydrate accepts null cleanup and can hydrate again after destroy', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let initCalls = 0;
    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;
          return null;
        },
      }),
    });

    await runtime.hydrate(element);
    expect(initCalls).toBe(1);
    expect(() => runtime.destroy()).not.toThrow();

    await runtime.hydrate(element);
    expect(initCalls).toBe(2);
    expect(() => runtime.destroy()).not.toThrow();
  });

  test('direct hydrate rejects invalid init cleanup without invoking onError', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let initCalls = 0;
    let onErrorCalls = 0;
    const runtime = createIslandRuntime({
      onError: () => {
        onErrorCalls += 1;
      },
      resolve: async () => ({
        init() {
          initCalls += 1;
          return {} as never;
        },
      }),
    });

    const expected =
      'Island "demo" init() must return a cleanup function, null, or undefined.';

    await expect(runtime.hydrate(element)).rejects.toThrow(expected);
    await expect(runtime.hydrate(element)).rejects.toThrow(expected);
    await settle();

    expect(initCalls).toBe(2);
    expect(onErrorCalls).toBe(0);
    expect(() => runtime.destroy()).not.toThrow();
  });

  test('routes a Promise-returning init synchronous-contract error to onError', async () => {
    setBody('<div data-island="demo"></div>');

    const errors: unknown[] = [];

    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => ({
        // Runtime validation protects JavaScript consumers too; TypeScript
        // rejects this shape at compile time.
        init: (() => Promise.reject(new Error('invalid async init'))) as never,
      }),
    });

    runtime.scan(document);

    await waitFor(() => errors.length > 0);
    expect(firstError(errors).message).toBe(
      'Island "demo" init() must be synchronous and must not return a PromiseLike value.',
    );

    runtime.destroy();
  });

  test('routes a throwing getMediaQuery to onError for media islands', () => {
    setBody('<div data-island="demo" data-client="media"></div>');

    const errors: unknown[] = [];

    const runtime = createIslandRuntime({
      getMediaQuery: () => {
        throw new Error('getMediaQuery failed');
      },
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => ({
        init() {},
      }),
    });

    // getMediaQuery is read synchronously while scheduling a media island.
    runtime.scan(document);

    expect(errors).toHaveLength(1);
    expect(firstError(errors).message).toBe('getMediaQuery failed');

    runtime.destroy();
  });

  test('defaults onError to console.error with the host and island name', async () => {
    setBody('<div data-island="demo"></div>');
    const host = getElement('[data-island="demo"]');

    const calls: unknown[][] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => {
      calls.push(args);
    };

    try {
      const runtime = createIslandRuntime({
        resolve: async () => {
          throw new Error('resolve failed');
        },
      });

      runtime.scan(document);

      await waitFor(() => calls.length > 0);

      // Every onError argument reaches the console, so a page with many
      // islands shows which host failed, not only what went wrong.
      const [error, element, name] = calls[0] ?? [];
      expect(calls[0]).toHaveLength(3);
      expect(firstError([error]).message).toBe('resolve failed');
      expect(element).toBe(host);
      expect(name).toBe('demo');

      runtime.destroy();
    } finally {
      console.error = original;
    }
  });
});

describe('islands defaults and discovery', () => {
  test('default props accept JSON, default when missing, and reject malformed or empty data', async () => {
    setBody(
      `<div id="valid" data-island="valid" data-props='{"count":2,"label":"ready"}'></div>` +
        '<div id="invalid" data-island="invalid" data-props="not-json"></div>' +
        '<div id="empty" data-island="empty" data-props=""></div>' +
        '<div id="missing" data-island="missing"></div>',
    );

    const received = new Map<string, unknown>();
    const errors: Array<{ element: Element; error: unknown }> = [];
    const runtime = createIslandRuntime({
      onError: (error, element) => {
        errors.push({ element, error });
      },
      resolve: async () => ({
        init(element, props) {
          received.set(element.id, props);
        },
      }),
    });

    const dispose = runtime.scan(document);
    await waitFor(() => received.size === 2 && errors.length === 2);

    expect(received.get('valid')).toEqual({ count: 2, label: 'ready' });
    expect(received.get('missing')).toEqual({});
    expect(received.has('invalid')).toBe(false);
    expect(received.has('empty')).toBe(false);
    expect(errors.map(({ element }) => element.id).sort()).toEqual([
      'empty',
      'invalid',
    ]);
    expect(errors.every(({ error }) => error instanceof SyntaxError)).toBe(
      true,
    );

    dispose();
  });

  test('accepts default function island modules', async () => {
    setBody('<div data-island="default-function"></div>');

    const initialized: string[] = [];
    const runtime = createIslandRuntime({
      resolve: async () => ({
        default: (element: Element) => {
          initialized.push(element.getAttribute('data-island') ?? '');
        },
      }),
    });

    const element = getElement('[data-island]');

    await runtime.hydrate(element);

    expect(initialized).toEqual(['default-function']);

    runtime.destroy();
  });

  test('runs the named init of a module that also has a default function', async () => {
    setBody('<div data-island="both-shapes"></div>');

    const initialized: string[] = [];
    const runtime = createIslandRuntime({
      resolve: async () => ({
        default: () => {
          initialized.push('default');
        },
        init: () => {
          initialized.push('named');
        },
      }),
    });

    await runtime.hydrate(getElement('[data-island]'));

    expect(initialized).toEqual(['named']);

    runtime.destroy();
  });

  test('rejects default object island modules', async () => {
    setBody('<div data-island="default-object"></div>');

    const element = getElement('[data-island]');

    let initCalls = 0;
    let resolveCalls = 0;
    const runtime = createIslandRuntime({
      resolve: async () => {
        resolveCalls += 1;

        // Runtime validation protects JavaScript consumers too; TypeScript
        // rejects this shape at compile time.
        return {
          default: {
            init() {
              initCalls += 1;
            },
          },
        } as never;
      },
    });

    const expected =
      'Island module "default-object" does not export a supported init function.';

    await expect(runtime.hydrate(element)).rejects.toThrow(expected);
    await expect(runtime.hydrate(element)).rejects.toThrow(expected);

    expect(resolveCalls).toBe(2);
    expect(initCalls).toBe(0);

    runtime.destroy();
  });

  test('scan includes a matching element passed as the root', async () => {
    const root = document.createElement('section');
    root.setAttribute('data-island', 'root');
    document.body.append(root);

    let initializedWith: Element | null = null;
    const runtime = createIslandRuntime({
      resolve: async () => ({
        init(element) {
          initializedWith = element;
        },
      }),
    });

    const cleanup = runtime.scan(root);
    await waitFor(() => initializedWith !== null);

    expect(initializedWith).toBe(root);

    cleanup();
    runtime.destroy();
  });

  test('scan includes a matching root element from another window realm', async () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);

    const foreignDocument = frame.contentDocument;

    if (!foreignDocument?.body) {
      throw new Error('Expected the iframe document to be available.');
    }

    const root = foreignDocument.createElement('section');
    root.setAttribute('data-island', 'foreign-root');
    foreignDocument.body.append(root);

    // This is the condition that made `instanceof Element` realm-sensitive.
    expect(root instanceof Element).toBe(false);

    let initializedWith: Element | null = null;
    const runtime = createIslandRuntime({
      resolve: async () => ({
        init(element) {
          initializedWith = element;
        },
      }),
    });

    const cleanup = runtime.scan(root);
    await waitFor(() => initializedWith !== null);

    expect(initializedWith).toBe(root);

    cleanup();
    runtime.destroy();
  });

  test('scan configuration errors throw from scan() instead of reaching onError', async () => {
    setBody('<div data-island="demo"></div>');

    const errors: unknown[] = [];
    let resolveCalls = 0;
    const options = {
      onError: (error: unknown) => {
        errors.push(error);
      },
      resolve: async () => {
        resolveCalls += 1;
        return { init() {} };
      },
    };

    const badSelector = createIslandRuntime({ ...options, selector: '.' });
    expect(() => badSelector.scan(document)).toThrow();

    // A Text node is not a ParentNode, so only untyped JavaScript can pass it.
    const runtime = createIslandRuntime(options);
    const text = document.createTextNode('not a root') as unknown as ParentNode;
    expect(() => runtime.scan(text)).toThrow(TypeError);

    await settle();

    expect(errors).toEqual([]);
    expect(resolveCalls).toBe(0);
  });

  test('explicitly undefined options fall back to their defaults', async () => {
    setBody(`<div data-island="counter" data-props='{"start":3}'></div>`);

    const received: Array<[string, unknown]> = [];
    // Every optional member set to undefined, as a caller forwarding optional
    // configuration does. Each must fall back to its default exactly as an
    // omitted member does; a defaults-object spread, for one, would let these
    // undefined values override the defaults instead.
    const runtime = createIslandRuntime({
      getMediaQuery: undefined,
      getName: undefined,
      getProps: undefined,
      getStrategy: undefined,
      idleTimeout: undefined,
      onError: undefined,
      resolve: async (name) => ({
        init(_element, props) {
          received.push([name, props]);
        },
      }),
      selector: undefined,
      visibleRootMargin: undefined,
    });

    // Default selector, name, props, and `load` strategy all have to apply
    // for this island to hydrate with these arguments.
    const dispose = runtime.scan(document);
    await waitFor(() => received.length === 1);

    expect(received).toEqual([['counter', { start: 3 }]]);

    dispose();
  });
});

describe('islands activation strategies', () => {
  test('visible: hydrates only once the element is scrolled into view', async () => {
    setBody(
      '<div style="height: 5000px"></div>' +
        '<div data-island="demo" data-client="visible">below the fold</div>',
    );

    const element = getElement('[data-island="demo"]');

    let initCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;
        },
      }),
    });

    runtime.scan(document);

    // The island sits well below the viewport, so it must not hydrate yet.
    await settle();
    expect(initCalls).toBe(0);

    element.scrollIntoView();

    await waitFor(() => initCalls === 1);
    expect(initCalls).toBe(1);

    runtime.destroy();
  });

  test('media: hydrates immediately when the query already matches', async () => {
    setBody(
      '<div data-island="demo" data-client="media" data-media="(min-width: 1px)"></div>',
    );

    let initCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;
        },
      }),
    });

    runtime.scan(document);

    await waitFor(() => initCalls === 1);
    expect(initCalls).toBe(1);

    runtime.destroy();
  });

  test('media: does not hydrate while the query does not match', async () => {
    setBody(
      '<div data-island="demo" data-client="media" data-media="(min-width: 999999px)"></div>',
    );

    let initCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;
        },
      }),
    });

    const cleanup = runtime.scan(document);

    await settle();
    expect(initCalls).toBe(0);

    // Cleanup must not hydrate either. This query never matches, so removal of
    // the change listener itself is checked against a stub in "media: removes
    // its change listener on cleanup".
    cleanup();
    await settle();
    expect(initCalls).toBe(0);

    runtime.destroy();
  });

  test('media: hydrates when the query starts matching', async () => {
    const media = installFakeMatchMedia(false);

    try {
      setBody(
        '<div data-island="demo" data-client="media" data-media="(stub)"></div>',
      );

      let initCalls = 0;

      const runtime = createIslandRuntime({
        resolve: async () => ({
          init() {
            initCalls += 1;
          },
        }),
      });

      runtime.scan(document);

      // A change listener is registered while the query does not yet match,
      // and nothing hydrates before it does.
      expect(media.state.added).toBe(1);
      await settle();
      expect(initCalls).toBe(0);

      // The query begins matching.
      media.state.matches = true;
      media.state.handler?.({ matches: true });

      await waitFor(() => initCalls === 1);
      expect(initCalls).toBe(1);

      runtime.destroy();
    } finally {
      media.restore();
    }
  });

  test('media: removes its change listener on cleanup', async () => {
    const media = installFakeMatchMedia(false);

    try {
      setBody(
        '<div data-island="demo" data-client="media" data-media="(stub)"></div>',
      );

      let initCalls = 0;

      const runtime = createIslandRuntime({
        resolve: async () => ({
          init() {
            initCalls += 1;
          },
        }),
      });

      const cleanup = runtime.scan(document);

      expect(media.state.added).toBe(1);

      cleanup();

      // The listener was detached, so a later match cannot hydrate.
      expect(media.state.removed).toBe(1);
      expect(media.state.handler).toBeNull();

      media.state.matches = true;
      await settle();
      expect(initCalls).toBe(0);

      runtime.destroy();
    } finally {
      media.restore();
    }
  });

  test('idle: hydrates when the browser becomes idle', async () => {
    setBody('<div data-island="demo" data-client="idle"></div>');

    let initCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;
        },
      }),
    });

    runtime.scan(document);

    await waitFor(() => initCalls === 1, 2000);
    expect(initCalls).toBe(1);

    runtime.destroy();
  });

  // The generation token alone would also stop this activation; cancelling the
  // idle callback itself is checked by "idle forwards idleTimeout and cancels
  // the idle callback".
  test('idle: scan cleanup before activation prevents hydration', async () => {
    setBody('<div data-island="demo" data-client="idle"></div>');

    let initCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;
        },
      }),
    });

    const cleanup = runtime.scan(document);
    cleanup();

    await settle();
    expect(initCalls).toBe(0);

    runtime.destroy();
  });

  // The default strategy's twin of the idle case above; here too the
  // generation token alone would stop the activation.
  test('load: scan cleanup before activation prevents hydration', async () => {
    setBody('<div data-island="demo"></div>');

    let initCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;
        },
      }),
    });

    const cleanup = runtime.scan(document);
    cleanup();

    await settle();
    expect(initCalls).toBe(0);

    runtime.destroy();
  });

  test('does not read the media query for non-media islands', () => {
    setBody('<div data-island="demo" data-client="load"></div>');

    let mediaReads = 0;

    const runtime = createIslandRuntime({
      getMediaQuery: () => {
        mediaReads += 1;
        return null;
      },
      resolve: async () => ({
        init() {},
      }),
    });

    runtime.scan(document);

    expect(mediaReads).toBe(0);

    runtime.destroy();
  });
});

describe('islands retry and disposal robustness', () => {
  test('getStrategy re-entering scan preserves replacement schedule ownership', async () => {
    const media = installTrackedMatchMedia();

    try {
      setBody('<div data-island="demo"></div>');

      let currentDispose: (() => void) | undefined;
      let getStrategyCalls = 0;
      let resolveCalls = 0;
      let runtime!: ReturnType<typeof createIslandRuntime>;

      runtime = createIslandRuntime({
        getMediaQuery: () => '(stub)',
        getStrategy: () => {
          getStrategyCalls += 1;

          if (getStrategyCalls === 1) {
            currentDispose = runtime.scan(document);
          }

          return 'media';
        },
        resolve: async () => {
          resolveCalls += 1;

          return { init: () => undefined };
        },
      });

      const staleDispose = runtime.scan(document);

      expect(getStrategyCalls).toBe(2);
      expect(media.listeners.size).toBe(1);

      if (!currentDispose) {
        throw new Error('Expected the reentrant scan cleanup.');
      }

      // The outer call lost generation ownership. Its cleanup is inert, while
      // the reentrant call still owns and can cancel the one live listener.
      staleDispose();
      expect(media.listeners.size).toBe(1);

      currentDispose();
      expect(media.listeners.size).toBe(0);

      await settle();
      expect(resolveCalls).toBe(0);

      runtime.destroy();
    } finally {
      media.restore();
    }
  });

  test('a stale scheduling error does not invalidate a reentrant replacement', () => {
    const media = installTrackedMatchMedia();

    try {
      setBody('<div data-island="demo"></div>');

      const errors: unknown[] = [];
      let currentDispose: (() => void) | undefined;
      let getStrategyCalls = 0;
      let runtime!: ReturnType<typeof createIslandRuntime>;

      runtime = createIslandRuntime({
        getMediaQuery: () => '(stub)',
        getStrategy: () => {
          getStrategyCalls += 1;

          if (getStrategyCalls === 1) {
            currentDispose = runtime.scan(document);
            throw new Error('stale strategy failed');
          }

          return 'media';
        },
        onError: (error) => {
          errors.push(error);
        },
        resolve: async () => ({ init: () => undefined }),
      });

      const staleDispose = runtime.scan(document);

      expect(getStrategyCalls).toBe(2);
      expect(errors).toHaveLength(1);
      expect(firstError(errors).message).toBe('stale strategy failed');
      expect(media.listeners.size).toBe(1);

      if (!currentDispose) {
        throw new Error('Expected the reentrant scan cleanup.');
      }

      staleDispose();
      expect(media.listeners.size).toBe(1);

      // The stale outer catch must not delete the replacement token, otherwise
      // this generation-scoped cleanup cannot reach its listener.
      currentDispose();
      expect(media.listeners.size).toBe(0);

      runtime.destroy();
    } finally {
      media.restore();
    }
  });

  test('resolve re-entering direct hydrate reuses the current generation', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let initCalls = 0;
    let reentrantHydration: Promise<void> | undefined;
    let resolveCalls = 0;
    let runtime!: ReturnType<typeof createIslandRuntime>;

    runtime = createIslandRuntime({
      resolve: async () => {
        resolveCalls += 1;

        if (resolveCalls === 1) {
          reentrantHydration = runtime.hydrate(element);
        }

        return {
          init() {
            initCalls += 1;
          },
        };
      },
    });

    await runtime.hydrate(element);
    await reentrantHydration;

    expect(resolveCalls).toBe(1);
    expect(initCalls).toBe(1);

    runtime.destroy();
  });

  test('resolve re-entering scan reuses the current generation', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let disposeScan: (() => void) | undefined;
    let initCalls = 0;
    let resolveCalls = 0;
    let runtime!: ReturnType<typeof createIslandRuntime>;

    runtime = createIslandRuntime({
      resolve: async () => {
        resolveCalls += 1;

        if (resolveCalls === 1) {
          disposeScan = runtime.scan(document);
        }

        return {
          init() {
            initCalls += 1;
          },
        };
      },
    });

    await runtime.hydrate(element);

    expect(resolveCalls).toBe(1);
    expect(initCalls).toBe(1);

    disposeScan?.();
    runtime.destroy();
  });

  test('destroy inside resolve prevents initialization', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let initCalls = 0;
    let resolveCalls = 0;
    let runtime!: ReturnType<typeof createIslandRuntime>;

    runtime = createIslandRuntime({
      resolve: async () => {
        resolveCalls += 1;
        runtime.destroy();

        return {
          init() {
            initCalls += 1;
          },
        };
      },
    });

    await runtime.hydrate(element);

    expect(resolveCalls).toBe(1);
    expect(initCalls).toBe(0);
  });

  test('immediate destroy cancels direct hydration before resolve starts', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let initCalls = 0;
    let resolveCalls = 0;
    const runtime = createIslandRuntime({
      resolve: async () => {
        resolveCalls += 1;

        return {
          init() {
            initCalls += 1;
          },
        };
      },
    });

    const hydration = runtime.hydrate(element);
    runtime.destroy();

    await hydration;
    expect(resolveCalls).toBe(0);
    expect(initCalls).toBe(0);
  });

  test('scan cleanup after activation cancels hydration before resolve starts', async () => {
    setBody('<div data-island="demo"></div>');

    let initCalls = 0;
    let resolveCalls = 0;
    const runtime = createIslandRuntime({
      resolve: async () => {
        resolveCalls += 1;

        return {
          init() {
            initCalls += 1;
          },
        };
      },
    });

    const disposeScan = runtime.scan(document);

    // The load activation runs first and creates the hydration task. Cleanup
    // then invalidates that generation before the task starts user callbacks.
    queueMicrotask(disposeScan);

    await settle();
    expect(resolveCalls).toBe(0);
    expect(initCalls).toBe(0);

    runtime.destroy();
  });

  test('concurrent direct hydration shares one resolve and init attempt', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let resolveCalls = 0;
    let initCalls = 0;
    let releaseModule!: (moduleValue: { init: () => undefined }) => void;
    const modulePromise = new Promise<{ init: () => undefined }>((resolve) => {
      releaseModule = resolve;
    });
    const runtime = createIslandRuntime({
      resolve: () => {
        resolveCalls += 1;
        return modulePromise;
      },
    });

    // Counting resolves and inits cannot tell sharing apart from a second call
    // that replaces the first (whose run then bails out early) or one that
    // returns without awaiting the attempt: both still resolve once and init
    // once. Only settlement shows it — neither caller may finish early.
    const settled: string[] = [];
    const first = runtime.hydrate(element).then(() => {
      settled.push('first');
    });
    const second = runtime.hydrate(element).then(() => {
      settled.push('second');
    });

    await waitFor(() => resolveCalls === 1);
    expect(settled).toEqual([]);

    releaseModule({
      init() {
        initCalls += 1;
      },
    });

    await Promise.all([first, second]);
    expect(settled.sort()).toEqual(['first', 'second']);
    expect(resolveCalls).toBe(1);
    expect(initCalls).toBe(1);

    runtime.destroy();
  });

  test('concurrent direct hydration shares one failure', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let rejectModule: ((error: Error) => void) | undefined;
    const runtime = createIslandRuntime({
      resolve: () =>
        new Promise<IslandModuleLike>((_resolveModule, reject) => {
          rejectModule = reject;
        }),
    });

    const first = runtime.hydrate(element);
    const second = runtime.hydrate(element);

    await waitFor(() => rejectModule !== undefined);
    rejectModule?.(new Error('resolve failed'));

    await Promise.all([
      expect(first).rejects.toThrow('resolve failed'),
      expect(second).rejects.toThrow('resolve failed'),
    ]);

    runtime.destroy();
  });

  test('disposing while resolve is pending prevents stale init from running', async () => {
    setBody('<div data-island="demo"></div>');

    let resolveCalls = 0;
    let initCalls = 0;
    let releaseModule!: (moduleValue: { init: () => undefined }) => void;
    const modulePromise = new Promise<{ init: () => undefined }>((resolve) => {
      releaseModule = resolve;
    });
    const runtime = createIslandRuntime({
      resolve: () => {
        resolveCalls += 1;
        return modulePromise;
      },
    });

    const dispose = runtime.scan(document);
    await waitFor(() => resolveCalls === 1);

    dispose();
    releaseModule({
      init() {
        initCalls += 1;
      },
    });

    await settle();
    expect(initCalls).toBe(0);

    runtime.destroy();
  });

  // The token twin of "a removed host resolving to an unsupported module
  // reports nothing" in the placement guard suite: here the host stays
  // connected and only its generation is gone. Module-shape validation is one
  // of the runtime's own checks, so a stale generation is discarded before it.
  test('a disposed pending generation resolving to an unsupported module reports nothing', async () => {
    setBody('<div data-island="demo"></div>');

    const errors: unknown[] = [];
    let releaseModule: (() => void) | undefined;
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: () =>
        new Promise<IslandModuleLike>((resolveModule) => {
          releaseModule = () => {
            resolveModule({} as never);
          };
        }),
    });

    const dispose = runtime.scan(document);
    await waitFor(() => releaseModule !== undefined);

    dispose();
    expect(getElement('[data-island="demo"]').isConnected).toBe(true);

    releaseModule?.();
    await settle();

    expect(errors).toEqual([]);

    runtime.destroy();
  });

  test('rescanning a hydrated island neither reinitializes nor double-cleans it', async () => {
    // Both disposal orders. The rescan hands back a handle to the existing
    // generation, so whichever handle runs first releases the island and the
    // other no-ops. Running only the newer handle first would pass even if the
    // rescan had minted a new generation and orphaned the original handle.
    for (const firstHandle of ['original', 'rescan'] as const) {
      setBody('<div data-island="demo"></div>');

      let initCalls = 0;
      let cleanupCalls = 0;
      const runtime = createIslandRuntime({
        resolve: async () => ({
          init() {
            initCalls += 1;

            return () => {
              cleanupCalls += 1;
            };
          },
        }),
      });

      const originalDispose = runtime.scan(document);
      await waitFor(() => initCalls === 1);

      const rescanDispose = runtime.scan(document);
      await settle();
      expect(initCalls).toBe(1);

      const [first, second] =
        firstHandle === 'original'
          ? [originalDispose, rescanDispose]
          : [rescanDispose, originalDispose];

      first();
      expect(cleanupCalls, `${firstHandle} handle first`).toBe(1);

      second();
      expect(cleanupCalls, `${firstHandle} handle first`).toBe(1);
    }
  });

  test('stale scan cleanup does not dispose a newer generation', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let initCalls = 0;
    const cleaned: number[] = [];

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;
          const generation = initCalls;

          return () => {
            cleaned.push(generation);
          };
        },
      }),
    });

    const disposeFirst = runtime.scan(document);
    await waitFor(() => initCalls === 1);

    // Release generation one without calling its handle. A handle that has
    // already run is inert through idempotence alone, which would hide a
    // missing generation check; this one must be stopped by its token.
    runtime.dispose(element);
    expect(cleaned).toEqual([1]);

    const disposeSecond = runtime.scan(document);
    await waitFor(() => initCalls === 2);

    // This handle belongs to generation one and must not touch generation two.
    disposeFirst();
    expect(cleaned).toEqual([1]);

    disposeSecond();
    expect(cleaned).toEqual([1, 2]);
  });

  test('replacement does not wait for a stale module resolution', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    const cleaned: number[] = [];
    let initCalls = 0;
    let resolveCalls = 0;
    let releaseFirst = (): void => {};
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const runtime = createIslandRuntime({
      resolve: async () => {
        resolveCalls += 1;
        const generation = resolveCalls;

        if (generation === 1) {
          await firstGate;
        }

        return {
          init(host: Element) {
            initCalls += 1;
            host.textContent = `generation ${generation}`;

            return () => {
              cleaned.push(generation);
            };
          },
        };
      },
    });

    const disposeFirst = runtime.scan(document);
    await waitFor(() => resolveCalls === 1);

    disposeFirst();
    const disposeSecond = runtime.scan(document);

    await waitFor(() => element.textContent === 'generation 2');
    expect(resolveCalls).toBe(2);
    expect(initCalls).toBe(1);

    releaseFirst();
    await settle();
    expect(initCalls).toBe(1);
    expect(element.textContent).toBe('generation 2');

    disposeSecond();
    expect(cleaned).toEqual([2]);
  });

  test('a failed direct hydration can be retried', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let attempts = 0;
    let fail = true;
    let initCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => {
        attempts += 1;

        if (fail) {
          throw new Error('module load failed');
        }

        return {
          init() {
            initCalls += 1;
          },
        };
      },
    });

    await expect(runtime.hydrate(element)).rejects.toThrow(
      'module load failed',
    );

    fail = false;

    await runtime.hydrate(element);

    expect(attempts).toBe(2);
    expect(initCalls).toBe(1);

    runtime.destroy();
  });

  // The scheduled twin of the test above. A settled attempt must release its
  // pending entry and its generation, or a rescan treats the dead attempt as
  // still in flight and never retries. A stale scheduled entry left behind does
  // not block this retry — its token is reclaimed — so that case is pinned
  // separately, by the "direct hydrate after a failed scan" tests.
  test('a failed scheduled hydration can be retried by a later scan', async () => {
    const media = installFakeMatchMedia(true);

    try {
      setBody(
        '<div data-island="demo" data-client="media" data-media="(stub)"></div>',
      );

      let attempts = 0;
      let fail = true;
      let initCalls = 0;
      const errors: unknown[] = [];

      const runtime = createIslandRuntime({
        onError: (error) => {
          errors.push(error);
        },
        resolve: async () => {
          attempts += 1;

          if (fail) {
            throw new Error('resolve failed');
          }

          return {
            init() {
              initCalls += 1;
            },
          };
        },
      });

      runtime.scan(document);

      await waitFor(() => errors.length === 1);
      expect(attempts).toBe(1);

      // Rescanning the same element must retry now that it is no longer
      // tracked as scheduled or pending.
      fail = false;
      runtime.scan(document);

      await waitFor(() => initCalls === 1);
      expect(attempts).toBe(2);

      runtime.destroy();
    } finally {
      media.restore();
    }
  });

  test('scheduled: reentrant disposal cleanup errors route to onError', async () => {
    setBody('<div data-island="demo"></div>');

    const errors: unknown[] = [];
    let runtime!: ReturnType<typeof createIslandRuntime>;

    runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => ({
        init: () => {
          runtime.destroy();
          return () => {
            throw new Error('stale cleanup failed');
          };
        },
      }),
    });

    runtime.scan(document);

    await waitFor(() => errors.length > 0);
    expect(firstError(errors).message).toBe('stale cleanup failed');
  });

  test('direct hydrate: reentrant disposal cleanup errors reject without onError', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    const errors: unknown[] = [];
    let runtime!: ReturnType<typeof createIslandRuntime>;

    runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => ({
        init: () => {
          runtime.destroy();
          return () => {
            throw new Error('stale cleanup failed');
          };
        },
      }),
    });

    const hydratePromise = runtime.hydrate(element);

    await expect(hydratePromise).rejects.toThrow('stale cleanup failed');

    // The direct path is caller-owned, so onError must not fire.
    await settle();
    expect(errors).toHaveLength(0);
  });

  test('destroy runs island cleanup in a neutral context', async () => {
    setBody('<div data-island="demo"></div>');

    const [destroyNow, setDestroyNow] = signal(false);
    const [cleanupOnly, setCleanupOnly] = signal(0);
    let cleanupCalls = 0;
    let effectRuns = 0;
    let initCalls = 0;
    let nestedCleanups = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;

          return () => {
            cleanupOnly();
            cleanupCalls += 1;
            onCleanup(() => {
              nestedCleanups += 1;
            });
          };
        },
      }),
    });

    runtime.scan(document);
    await waitFor(() => initCalls === 1);

    const stopEffect = effect(() => {
      effectRuns += 1;

      if (destroyNow()) {
        runtime.destroy();
      }
    });

    expect(() => setDestroyNow(true)).not.toThrow();
    expect(cleanupCalls).toBe(1);
    expect(effectRuns).toBe(2);

    setCleanupOnly(1);
    expect(effectRuns).toBe(2);

    stopEffect();
    expect(nestedCleanups).toBe(0);
  });

  test('scan() inside an effect runs the option callbacks in a neutral context', () => {
    setBody(
      '<div data-island="menu" data-client="media"></div>' +
        '<div data-island="broken" data-client="sometimes"></div>',
    );

    // Every callback reads a signal and registers a cleanup, as one that picks
    // a strategy from app state might.
    const [setting, setSetting] = signal(0);
    let nestedCleanups = 0;
    const useSetting = (): void => {
      setting();
      onCleanup(() => {
        nestedCleanups += 1;
      });
    };
    const errors: unknown[] = [];

    const runtime = createIslandRuntime({
      getMediaQuery: () => {
        useSetting();
        return '(min-width: 1px)';
      },
      getStrategy: (element) => {
        useSetting();
        return element.getAttribute('data-client') as 'media';
      },
      onError: (error) => {
        useSetting();
        errors.push(error);
      },
      resolve: async () => ({ init() {} }),
    });

    let effectRuns = 0;
    const stopEffect = effect(() => {
      effectRuns += 1;
      onCleanup(runtime.scan(document));
    });

    setSetting(1);
    stopEffect();
    runtime.destroy();

    expect(effectRuns).toBe(1);
    expect(nestedCleanups).toBe(0);
    expect(errors).toHaveLength(1); // the unknown "sometimes" strategy
  });

  test('destroy disposes every island once, even when one cleanup throws', async () => {
    setBody(
      '<div data-island="a"></div>' +
        '<div data-island="b"></div>' +
        '<div data-island="c"></div>',
    );

    const cleaned: string[] = [];
    let inits = 0;

    const runtime = createIslandRuntime({
      resolve: async (name) => ({
        init() {
          inits += 1;

          return () => {
            cleaned.push(name);

            if (name === 'a') {
              throw new Error('cleanup a failed');
            }
          };
        },
      }),
    });

    runtime.scan(document);

    await waitFor(() => inits === 3);

    // The first cleanup error bubbles, but every island is still disposed.
    expect(() => {
      runtime.destroy();
    }).toThrow('cleanup a failed');

    expect(cleaned.sort()).toEqual(['a', 'b', 'c']);

    // destroy() is idempotent: a second call finds nothing left to tear down.
    expect(() => {
      runtime.destroy();
    }).not.toThrow();
    expect(cleaned).toHaveLength(3);
  });

  test('a scan cleanup disposes every island even when one cleanup throws', async () => {
    setBody(
      '<div data-island="a"></div>' +
        '<div data-island="b"></div>' +
        '<div data-island="c"></div>',
    );

    const cleaned: string[] = [];
    let inits = 0;

    const runtime = createIslandRuntime({
      resolve: async (name) => ({
        init() {
          inits += 1;

          return () => {
            cleaned.push(name);

            if (name === 'a') {
              throw new Error('cleanup a failed');
            }
          };
        },
      }),
    });

    const dispose = runtime.scan(document);

    await waitFor(() => inits === 3);

    // "a" was discovered first, so its cleanup runs first: a handle that
    // stopped at the first throw would strand "b" and "c". The first error
    // still bubbles.
    expect(() => {
      dispose();
    }).toThrow('cleanup a failed');

    expect(cleaned.sort()).toEqual(['a', 'b', 'c']);
  });
});

// Removes a global API from wherever it lives on the prototype chain and
// returns a restore function. Used to exercise scheduler fallbacks; on engines
// that never had the API (e.g. WebKit and requestIdleCallback) the fallback is
// already the natural path and the restore is a no-op.
function suppressGlobal(name: string): () => void {
  let target: object | null = globalThis;

  while (target && !Object.getOwnPropertyDescriptor(target, name)) {
    target = Object.getPrototypeOf(target);
  }

  if (!target) {
    return () => {};
  }

  const holder = target;
  const descriptor = Object.getOwnPropertyDescriptor(holder, name);
  Reflect.deleteProperty(holder, name);

  return () => {
    if (descriptor) {
      Object.defineProperty(holder, name, descriptor);
    }
  };
}

function replaceGlobal(name: string, value: unknown): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);

  Object.defineProperty(globalThis, name, {
    configurable: true,
    value,
    writable: true,
  });

  return () => {
    if (descriptor) {
      Object.defineProperty(globalThis, name, descriptor);
      return;
    }

    Reflect.deleteProperty(globalThis, name);
  };
}

describe('islands strategy validation and fallbacks', () => {
  test('a missing data-client keeps the load default', async () => {
    setBody('<div data-island="demo"></div>');

    // Hold the deferred strategies so that only `load` can activate. Waiting
    // for hydration alone would also pass with an idle or visible default,
    // since both activate on their own shortly afterwards.
    const restoreRequest = replaceGlobal('requestIdleCallback', () => 1);
    const restoreCancel = replaceGlobal('cancelIdleCallback', () => {});
    const restoreObserver = replaceGlobal(
      'IntersectionObserver',
      class {
        disconnect(): void {}
        observe(): void {}
      },
    );

    try {
      let initCalls = 0;
      const runtime = createIslandRuntime({
        resolve: async () => ({
          init() {
            initCalls += 1;
          },
        }),
      });

      const dispose = runtime.scan(document);
      await waitFor(() => initCalls === 1);
      dispose();
    } finally {
      restoreObserver();
      restoreCancel();
      restoreRequest();
    }
  });

  test('unknown and empty data-client report through onError and stay inactive', async () => {
    setBody(
      '<div id="typo" data-island="demo" data-client="visble"></div>' +
        '<div id="empty" data-island="demo" data-client=""></div>',
    );

    const errors: unknown[] = [];
    let initCalls = 0;
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => ({
        init() {
          initCalls += 1;
        },
      }),
    });

    runtime.scan(document);
    await settle();

    expect(initCalls).toBe(0);
    expect(errors).toHaveLength(2);
    expect(firstError(errors).message).toContain(
      'Unknown island activation strategy "visble"',
    );

    // Corrected markup activates normally on a later scan: an absent
    // attribute takes the load default and a recognized value schedules.
    getElement('#typo').setAttribute('data-client', 'load');
    getElement('#empty').removeAttribute('data-client');

    const dispose = runtime.scan(document);
    await waitFor(() => initCalls === 2);
    expect(errors).toHaveLength(2);
    dispose();
  });

  test('an invalid custom strategy reports through onError and stays inactive', async () => {
    setBody('<div data-island="demo"></div>');

    const errors: unknown[] = [];
    let resolveCalls = 0;
    const runtime = createIslandRuntime({
      getStrategy: (() => 'visble') as never,
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => {
        resolveCalls += 1;
        return {
          init() {},
        };
      },
    });

    runtime.scan(document);
    await settle();

    expect(errors).toHaveLength(1);
    expect(firstError(errors).message).toContain(
      'Unknown island activation strategy "visble"',
    );
    expect(resolveCalls).toBe(0);

    runtime.destroy();
  });

  test('idle forwards idleTimeout and cancels the idle callback', () => {
    setBody('<div data-island="demo" data-client="idle"></div>');

    let requestOptions: IdleRequestOptions | undefined;
    let canceledId: number | null = null;
    const restoreRequest = replaceGlobal('requestIdleCallback', ((
      _callback: IdleRequestCallback,
      options?: IdleRequestOptions,
    ): number => {
      requestOptions = options;
      return 17;
    }) as typeof globalThis.requestIdleCallback);
    const restoreCancel = replaceGlobal('cancelIdleCallback', ((
      id: number,
    ): void => {
      canceledId = id;
    }) as typeof globalThis.cancelIdleCallback);

    try {
      const runtime = createIslandRuntime({
        idleTimeout: 2500,
        resolve: async () => ({
          init() {},
        }),
      });

      const dispose = runtime.scan(document);

      expect(requestOptions).toEqual({ timeout: 2500 });
      expect(canceledId).toBeNull();

      dispose();
      expect(canceledId).toBe(17);

      runtime.destroy();
    } finally {
      restoreCancel();
      restoreRequest();
    }
  });

  test('visible forwards visibleRootMargin and deduplicates pending scans', () => {
    setBody('<div data-island="demo" data-client="visible"></div>');

    const element = getElement('[data-island="demo"]');

    let observerOptions: IntersectionObserverInit | undefined;
    let observed: Element | null = null;
    let disconnectCalls = 0;
    const FakeIntersectionObserver = class {
      constructor(
        _callback: IntersectionObserverCallback,
        options?: IntersectionObserverInit,
      ) {
        observerOptions = options;
      }

      disconnect(): void {
        disconnectCalls += 1;
      }

      observe(target: Element): void {
        observed = target;
      }
    };
    const restoreObserver = replaceGlobal(
      'IntersectionObserver',
      FakeIntersectionObserver as unknown as typeof IntersectionObserver,
    );

    try {
      const runtime = createIslandRuntime({
        resolve: async () => ({
          init() {},
        }),
        visibleRootMargin: '250px 0px',
      });

      const firstDispose = runtime.scan(document);
      const secondDispose = runtime.scan(document);

      expect(observerOptions).toEqual({ rootMargin: '250px 0px' });
      expect(observed).toBe(element);
      expect(disconnectCalls).toBe(0);

      secondDispose();
      expect(disconnectCalls).toBe(1);

      firstDispose();
      expect(disconnectCalls).toBe(1);

      runtime.destroy();
    } finally {
      restoreObserver();
    }
  });

  test('idle falls back to a short timer without requestIdleCallback', async () => {
    const restore = suppressGlobal('requestIdleCallback');

    try {
      setBody('<div data-island="demo" data-client="idle"></div>');

      let initCalls = 0;
      const runtime = createIslandRuntime({
        resolve: async () => ({
          init() {
            initCalls += 1;
          },
        }),
      });

      const dispose = runtime.scan(document);
      await waitFor(() => initCalls === 1);
      dispose();
    } finally {
      restore();
    }
  });

  test('visible falls back to a scheduled load without IntersectionObserver', async () => {
    const restore = suppressGlobal('IntersectionObserver');

    try {
      // The element sits far outside the viewport; without the observer the
      // strategy degrades to a scheduled load and hydrates anyway.
      setBody(
        '<div style="margin-top: 300vh" data-island="demo" data-client="visible"></div>',
      );

      let initCalls = 0;
      const runtime = createIslandRuntime({
        resolve: async () => ({
          init() {
            initCalls += 1;
          },
        }),
      });

      const dispose = runtime.scan(document);
      await waitFor(() => initCalls === 1);
      dispose();
    } finally {
      restore();
    }
  });

  test('media without a query reports through onError and stays inactive', async () => {
    setBody('<div data-island="demo" data-client="media"></div>');

    const errors: unknown[] = [];
    let initCalls = 0;
    let resolveCalls = 0;
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => {
        resolveCalls += 1;
        return {
          init() {
            initCalls += 1;
          },
        };
      },
    });

    const dispose = runtime.scan(document);
    await settle();

    expect(initCalls).toBe(0);
    expect(resolveCalls).toBe(0);
    expect(errors).toHaveLength(1);
    expect(firstError(errors).message).toBe(
      'The "media" island activation strategy requires a non-empty media query.',
    );

    dispose();
  });
});

// A scheduled island can lose its host before the module arrives: a parent
// island takes over its own contents with mount(), a route view is swapped, or
// the element is simply removed. Hydration must stop rather than initialise an
// element that is no longer on the page. The mirror case matters just as much:
// scanning a DocumentFragment is supported, so "not connected" alone cannot be
// the test either. These tests cover activation, not retention — a scheduled
// visible/media generation is still tracked until it activates or its cleanup
// runs.
describe('islands placement guard', () => {
  test('an idle island removed before activation never hydrates', async () => {
    setBody('<div data-island="demo" data-client="idle" id="host"></div>');
    const host = getElement('#host');

    // The idle callback is driven explicitly rather than waited on. Left to
    // real timing this test would pass even if activation never fired at all,
    // which is the one outcome it must not be able to confuse with a pass.
    let fireIdle: (() => void) | undefined;
    const restoreRequest = replaceGlobal(
      'requestIdleCallback',
      (callback: () => void) => {
        fireIdle = callback;
        return 1;
      },
    );
    const restoreCancel = replaceGlobal('cancelIdleCallback', () => {
      fireIdle = undefined;
    });

    try {
      let initCalls = 0;
      let resolveCalls = 0;
      const errors: unknown[] = [];
      const runtime = createIslandRuntime({
        onError: (error) => {
          errors.push(error);
        },
        resolve: async () => {
          resolveCalls += 1;
          return {
            init() {
              initCalls += 1;
            },
          };
        },
      });

      const dispose = runtime.scan(document);
      expect(fireIdle).toBeTypeOf('function');

      host.remove();
      fireIdle?.();
      await settle();

      // Cancelled before the module was even requested, and silently: a removed
      // island is an ordinary outcome, not a failure to report.
      expect(resolveCalls).toBe(0);
      expect(initCalls).toBe(0);
      expect(errors).toEqual([]);

      dispose();
    } finally {
      restoreRequest();
      restoreCancel();
    }
  });

  test('removing the whole scanned root cancels its islands', async () => {
    setBody('<div id="route"><div data-island="demo"></div></div>');
    const route = getElement('#route');

    let resolveCalls = 0;
    let initCalls = 0;
    const errors: unknown[] = [];
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => {
        resolveCalls += 1;
        return {
          init() {
            initCalls += 1;
          },
        };
      },
    });

    const dispose = runtime.scan(route);
    // A removed subtree still contains its descendants, so containment alone
    // would keep this island hydrating. The root was connected at scan time,
    // so being connected is what it is held to.
    route.remove();
    await settle();

    expect(resolveCalls).toBe(0);
    expect(initCalls).toBe(0);
    expect(errors).toEqual([]);

    dispose();
  });

  test('a removed form host whose control is named isConnected never hydrates', async () => {
    // A form's named controls shadow its own properties, so `isConnected` on
    // these forms returns their input. The connected twin proves that
    // activation ran, so the removed host cannot pass by never being tried.
    setBody(
      '<form data-island="removed" id="removed"><input name="isConnected"></form>' +
        '<form data-island="kept"><input name="isConnected"></form>',
    );
    const removed = getElement('#removed');

    const requested: string[] = [];
    const initialised: string[] = [];
    const errors: unknown[] = [];
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: async (name) => {
        requested.push(name);
        return {
          init() {
            initialised.push(name);
          },
        };
      },
    });

    const dispose = runtime.scan(document);
    removed.remove();
    await waitFor(() => initialised.length > 0);
    await settle();

    expect(requested).toEqual(['kept']);
    expect(initialised).toEqual(['kept']);
    expect(errors).toEqual([]);

    dispose();
  });

  test('a child island removed by its parent mount() never hydrates', async () => {
    setBody(
      '<div data-island="parent"><div data-island="child" id="child"></div></div>',
    );
    const child = getElement('#child');

    let parentInits = 0;
    let childInits = 0;
    let releaseChild: (() => void) | undefined;
    const errors: unknown[] = [];
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: (name) => {
        if (name === 'parent') {
          return Promise.resolve({
            init(element: Element) {
              parentInits += 1;
              // The parent owns its contents, so mount() clears them — taking
              // the child island's host with them. Returning the mount cleanup
              // is the island contract: the scope is torn down with the island.
              return mount(element as HTMLElement, (scope) => {
                scope.append(document.createTextNode('parent owns this'));
              });
            },
          });
        }

        // Held open deliberately: the test releases it after the parent has
        // taken over, so the child's module lands when its host is already
        // gone. Timing is driven, not waited on.
        return new Promise<IslandModuleLike>((resolveModule) => {
          releaseChild = () => {
            resolveModule({
              init() {
                childInits += 1;
              },
            });
          };
        });
      },
    });

    const dispose = runtime.scan(document);
    await waitFor(() => parentInits === 1 && releaseChild !== undefined);

    // The parent has already cleared its contents; now let the child's module
    // arrive for a host that is no longer in the document.
    releaseChild?.();
    await settle();

    expect(parentInits).toBe(1);
    expect(childInits).toBe(0);
    expect(child.isConnected).toBe(false);
    expect(errors).toEqual([]);
    expect(document.body.textContent).toContain('parent owns this');

    dispose();
  });

  // The reverse loading order of the test above: the child's module wins, so
  // the child is already active when the parent takes the DOM away. The
  // placement guard covers hydration only, so this half is the application's
  // to handle — see docs/islands.md § Islands That Contain Islands.
  test('an active child island keeps running after its parent replaces the DOM', async () => {
    setBody(
      '<div data-island="parent"><div data-island="child" id="child"></div></div>',
    );
    const child = getElement('#child');
    const [pulse, setPulse] = signal(0);

    let childRuns = 0;
    let childCleanups = 0;
    let releaseParent: (() => void) | undefined;
    const errors: unknown[] = [];
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: (name) => {
        if (name === 'child') {
          return Promise.resolve({
            init() {
              const stop = effect(() => {
                pulse();
                childRuns += 1;
              });

              return () => {
                stop();
                childCleanups += 1;
              };
            },
          });
        }

        // Held open deliberately so the child is already active by the time
        // the parent takes over. Timing is driven, not waited on.
        return new Promise<IslandModuleLike>((resolveModule) => {
          releaseParent = () => {
            resolveModule({
              init(element: Element) {
                return mount(element as HTMLElement, (scope) => {
                  scope.append(document.createTextNode('parent owns this'));
                });
              },
            });
          };
        });
      },
    });

    const dispose = runtime.scan(document);
    await waitFor(() => childRuns === 1 && releaseParent !== undefined);

    releaseParent?.();
    await waitFor(() => document.body.textContent === 'parent owns this');

    // Nothing observed the removal, so the child generation is untouched.
    expect(child.isConnected).toBe(false);
    expect(childCleanups).toBe(0);

    setPulse(1);
    expect(childRuns).toBe(2);

    // Only the scan cleanup that discovered it (or destroy()) releases it.
    dispose();
    expect(childCleanups).toBe(1);

    setPulse(2);
    expect(childRuns).toBe(2);
    expect(errors).toEqual([]);
  });

  test('a parent that disposes its descendants before mount() tears them down', async () => {
    setBody(
      '<div data-island="parent"><div data-island="child" id="child"></div>' +
        '<div data-island="manual" data-manual id="manual"></div></div>',
    );
    const child = getElement('#child');
    const manual = getElement('#manual');
    const [pulse, setPulse] = signal(0);

    let childRuns = 0;
    let childCleanups = 0;
    let manualRuns = 0;
    let manualCleanups = 0;
    let parentCleanups = 0;
    let releaseParent: (() => void) | undefined;
    const errors: unknown[] = [];
    const runtime: ReturnType<typeof createIslandRuntime> = createIslandRuntime(
      {
        onError: (error) => {
          errors.push(error);
        },
        // The manual-island pattern examples/islands-basic teaches: islands
        // marked data-manual opt out of scanning and are hydrated directly.
        selector: '[data-island]:not([data-manual])',
        resolve: (name) => {
          if (name === 'child') {
            return Promise.resolve({
              init() {
                const stop = effect(() => {
                  pulse();
                  childRuns += 1;
                });

                return () => {
                  stop();
                  childCleanups += 1;
                };
              },
            });
          }

          if (name === 'manual') {
            return Promise.resolve({
              init() {
                const stop = effect(() => {
                  pulse();
                  manualRuns += 1;
                });

                return () => {
                  stop();
                  manualCleanups += 1;
                };
              },
            });
          }

          return new Promise<IslandModuleLike>((resolveModule) => {
            releaseParent = () => {
              resolveModule({
                init(element: Element) {
                  // The documented composition rule. Descendants only —
                  // dispose(element) would release this island's own
                  // generation. The query is deliberately broader than the
                  // runtime's selector so it also reaches the manually
                  // hydrated island; scan() would skip that one silently.
                  // Called before mount() clears the subtree, so each child
                  // tears down while its own DOM is still in place.
                  for (const descendant of element.querySelectorAll(
                    '[data-island]',
                  )) {
                    runtime.dispose(descendant);
                  }

                  const disposeMount = mount(
                    element as HTMLElement,
                    (scope) => {
                      scope.append(document.createTextNode('parent owns this'));
                    },
                  );

                  return () => {
                    parentCleanups += 1;
                    disposeMount();
                  };
                },
              });
            };
          });
        },
      },
    );

    const dispose = runtime.scan(document);

    // The selector excludes this one, so the scan above never discovers it.
    void runtime.hydrate(manual).catch((error: unknown) => {
      errors.push(error);
    });

    await waitFor(
      () => childRuns === 1 && manualRuns === 1 && releaseParent !== undefined,
    );

    releaseParent?.();
    await waitFor(() => childCleanups === 1 && manualCleanups === 1);

    // Both torn down with their DOM rather than left reacting against detached
    // nodes — the manual island included, which a scan(descendant) handle would
    // have left running because the selector excludes it.
    expect(child.isConnected).toBe(false);
    expect(manual.isConnected).toBe(false);
    setPulse(1);
    expect(childRuns).toBe(1);
    expect(manualRuns).toBe(1);

    // Disposing the descendants left the parent's own generation alone.
    expect(parentCleanups).toBe(0);
    expect(document.body.textContent).toBe('parent owns this');

    // The outer scan handle still holds the parent, and the already-released
    // child generation is not disposed twice.
    dispose();
    expect(parentCleanups).toBe(1);
    expect(childCleanups).toBe(1);
    expect(manualCleanups).toBe(1);
    expect(errors).toEqual([]);
  });

  test('an element removed while its module loads never initialises', async () => {
    setBody('<div data-island="demo" id="host"></div>');
    const host = getElement('#host');

    let initCalls = 0;
    let releaseModule: (() => void) | undefined;
    const errors: unknown[] = [];
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: () =>
        new Promise<IslandModuleLike>((resolveModule) => {
          releaseModule = () => {
            resolveModule({
              init() {
                initCalls += 1;
              },
            });
          };
        }),
    });

    const dispose = runtime.scan(document);
    await waitFor(() => releaseModule !== undefined);

    // The request is already in flight; the host leaves before it settles.
    host.remove();
    releaseModule?.();
    await settle();

    expect(initCalls).toBe(0);
    expect(errors).toEqual([]);

    dispose();
  });

  test('a scanned fragment hydrates while still detached', async () => {
    const fragment = document.createDocumentFragment();
    const host = document.createElement('div');
    host.setAttribute('data-island', 'demo');
    fragment.append(host);

    const hosts: Element[] = [];
    const runtime = createIslandRuntime({
      resolve: async () => ({
        init(element: Element) {
          hosts.push(element);
        },
      }),
    });

    const dispose = runtime.scan(fragment);
    await waitFor(() => hosts.length === 1);

    // Still inside the root it was scanned in, so it hydrates even though it
    // has never been connected to the document.
    expect(hosts).toEqual([host]);
    expect(host.isConnected).toBe(false);

    dispose();
  });

  test('a scanned fragment inserted before activation still hydrates', async () => {
    setBody('<div id="app"></div>');
    const app = getElement('#app');

    const fragment = document.createDocumentFragment();
    const host = document.createElement('div');
    host.setAttribute('data-island', 'demo');
    fragment.append(host);

    let initCalls = 0;
    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;
        },
      }),
    });

    const dispose = runtime.scan(fragment);
    // Inserted synchronously, before the load strategy's microtask activates
    // it. Moving out of the scanning root is fine: it is connected now.
    app.append(fragment);

    await waitFor(() => initCalls === 1);
    expect(host.isConnected).toBe(true);

    dispose();
  });

  test('a getName that removes the host skips the module request', async () => {
    setBody('<div data-island="demo" id="host"></div>');
    const host = getElement('#host');

    let resolveCalls = 0;
    let initCalls = 0;
    const errors: unknown[] = [];
    const runtime = createIslandRuntime({
      getName: (element) => {
        // User code between the first guard and resolve(): the host can be
        // gone by the time the name is known.
        host.remove();
        return element.getAttribute('data-island');
      },
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => {
        resolveCalls += 1;
        return {
          init() {
            initCalls += 1;
          },
        };
      },
    });

    const dispose = runtime.scan(document);
    await settle();

    expect(resolveCalls).toBe(0);
    expect(initCalls).toBe(0);
    expect(errors).toEqual([]);

    dispose();
  });

  test('a getProps that removes the host never reaches init()', async () => {
    setBody('<div data-island="demo" id="host"></div>');
    const host = getElement('#host');

    let initCalls = 0;
    const errors: unknown[] = [];
    const runtime = createIslandRuntime({
      getProps: (element) => {
        // getProps() is the last callback before init(); removing the host
        // here must still cancel rather than initialise off-DOM.
        host.remove();
        return element.getAttribute('data-props');
      },
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => ({
        init() {
          initCalls += 1;
        },
      }),
    });

    const dispose = runtime.scan(document);
    await settle();

    expect(initCalls).toBe(0);
    expect(errors).toEqual([]);

    dispose();
  });

  test('a getProps that calls destroy() never reaches init()', async () => {
    setBody('<div data-island="demo"></div>');

    let initCalls = 0;
    const errors: unknown[] = [];
    const runtime = createIslandRuntime({
      getProps: (element) => {
        // Invalidates the generation rather than the placement — the token
        // recheck has to sit after getProps() for this to be caught.
        runtime.destroy();
        return element.getAttribute('data-props');
      },
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => ({
        init() {
          initCalls += 1;
        },
      }),
    });

    const dispose = runtime.scan(document);
    await settle();

    expect(initCalls).toBe(0);
    expect(errors).toEqual([]);

    dispose();
  });

  test('a getName that removes the host is silent, not a missing-name error', async () => {
    setBody('<div data-island="demo" id="host"></div>');
    const host = getElement('#host');

    const errors: unknown[] = [];
    let resolveCalls = 0;
    const runtime = createIslandRuntime({
      getName: () => {
        // Removes the host and reports no name. The placement recheck has to
        // run ahead of the missing-name validation, or this surfaces as an
        // error about a name nobody is waiting on.
        host.remove();
        return null;
      },
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => {
        resolveCalls += 1;
        return { init() {} };
      },
    });

    const dispose = runtime.scan(document);
    await settle();

    expect(errors).toEqual([]);
    expect(resolveCalls).toBe(0);

    dispose();
  });

  test('a rejected resolve still reports even after the host is removed', async () => {
    setBody('<div data-island="demo" id="host"></div>');
    const host = getElement('#host');

    let rejectModule: (() => void) | undefined;
    const errors: unknown[] = [];
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: () =>
        new Promise<IslandModuleLike>((_resolveModule, reject) => {
          rejectModule = () => {
            reject(new Error('resolve failed'));
          };
        }),
    });

    const dispose = runtime.scan(document);
    await waitFor(() => rejectModule !== undefined);

    host.remove();
    rejectModule?.();
    await settle();

    // Silence is for cancellation, not for failure: the placement guard sits
    // after a *successful* resolution, so a rejection still reaches onError.
    expect(errors).toHaveLength(1);
    expect(firstError(errors).message).toBe('resolve failed');

    dispose();
  });

  test('a shadow root is not covered by the fragment exception', async () => {
    setBody('<div id="app"></div>');
    const app = getElement('#app');

    // Host starts detached, so the shadow root is disconnected at scan time —
    // the shape that a plain "was it detached when scanned?" rule would wave
    // through. Unlike an ordinary fragment, a shadow root never empties, so it
    // would go on vouching for this island forever.
    const shadowHost = document.createElement('div');
    const shadow = shadowHost.attachShadow({ mode: 'open' });
    const island = document.createElement('div');
    island.setAttribute('data-island', 'demo');
    shadow.append(island);

    let releaseModule: (() => void) | undefined;
    let initCalls = 0;
    const errors: unknown[] = [];
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: () =>
        new Promise<IslandModuleLike>((resolveModule) => {
          releaseModule = () => {
            resolveModule({
              init() {
                initCalls += 1;
              },
            });
          };
        }),
    });

    const dispose = runtime.scan(shadow);
    app.append(shadowHost);
    await waitFor(() => releaseModule !== undefined);

    // Inserting the host did not move the shadow children out.
    expect(shadow.contains(island)).toBe(true);

    shadowHost.remove();
    releaseModule?.();
    await settle();

    expect(initCalls).toBe(0);
    expect(errors).toEqual([]);

    dispose();
  });

  test('an island in an attached shadow root still hydrates', async () => {
    setBody('<div id="app"></div>');
    const app = getElement('#app');

    const shadowHost = document.createElement('div');
    app.append(shadowHost);
    const shadow = shadowHost.attachShadow({ mode: 'open' });
    const island = document.createElement('div');
    island.setAttribute('data-island', 'demo');
    shadow.append(island);

    let initCalls = 0;
    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;
        },
      }),
    });

    const dispose = runtime.scan(shadow);
    // Excluding shadow roots from the exception must not exclude them from
    // hydration: an island inside an attached shadow root is connected.
    await waitFor(() => initCalls === 1);
    expect(island.isConnected).toBe(true);

    dispose();
  });

  test('a removed host resolving to an unsupported module reports nothing', async () => {
    setBody('<div data-island="demo" id="host"></div>');
    const host = getElement('#host');

    let releaseModule: (() => void) | undefined;
    const errors: unknown[] = [];
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: () =>
        new Promise<IslandModuleLike>((resolveModule) => {
          releaseModule = () => {
            resolveModule({} as never);
          };
        }),
    });

    const dispose = runtime.scan(document);
    await waitFor(() => releaseModule !== undefined);

    host.remove();
    releaseModule?.();
    await settle();

    // Module-shape validation is one of the runtime's own checks, and those are
    // skipped once the host is gone. Contrast the rejected-resolve test above:
    // a failure the callback already produced still reports.
    expect(errors).toEqual([]);

    dispose();
  });

  test('a detached plain element root is not covered by the fragment exception', async () => {
    // The exception is scoped to DocumentFragment. An off-DOM element tree is
    // not covered: insert it first, or hydrate() its islands directly.
    const container = document.createElement('div');
    const host = document.createElement('div');
    host.setAttribute('data-island', 'demo');
    container.append(host);

    let initCalls = 0;
    const errors: unknown[] = [];
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => ({
        init() {
          initCalls += 1;
        },
      }),
    });

    const dispose = runtime.scan(container);
    await settle();

    expect(initCalls).toBe(0);
    expect(errors).toEqual([]);

    dispose();
  });

  test('hydrate() joining a scan generation inherits its placement rule', async () => {
    setBody('<div data-island="demo" id="host"></div>');
    const host = getElement('#host');

    let releaseModule: (() => void) | undefined;
    let initCalls = 0;
    const errors: unknown[] = [];
    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: () =>
        new Promise<IslandModuleLike>((resolveModule) => {
          releaseModule = () => {
            resolveModule({
              init() {
                initCalls += 1;
              },
            });
          };
        }),
    });

    const dispose = runtime.scan(document);
    // Wait until scan() has published its generation and the module request is
    // in flight, so the direct call joins it rather than starting its own.
    await waitFor(() => releaseModule !== undefined);

    const joined = runtime.hydrate(host);

    host.remove();
    releaseModule?.();
    await joined;
    await settle();

    // Skipping placement is a property of the generation, not of the call: this
    // hydrate() adopted scan()'s generation, so it adopted scan()'s rule.
    expect(initCalls).toBe(0);
    expect(errors).toEqual([]);

    dispose();
  });

  test('direct hydrate() stays caller-owned and ignores placement', async () => {
    // No scan root, so the caller named this element deliberately: building it
    // off-DOM and inserting it after hydration is a supported flow.
    const host = document.createElement('div');
    host.setAttribute('data-island', 'demo');

    const hosts: Element[] = [];
    const runtime = createIslandRuntime({
      resolve: async () => ({
        init(element: Element) {
          hosts.push(element);
        },
      }),
    });

    await runtime.hydrate(host);

    expect(hosts).toEqual([host]);
    expect(host.isConnected).toBe(false);

    runtime.destroy();
  });
});

// A direct hydrate() on an island a scan() has already scheduled must activate
// that generation in place, not replace it. Minting a fresh token here used to
// orphan the scan handle: its cleanup then matched nothing, so the island's own
// cleanup became unreachable and the scan's placement rule stopped applying.
describe('islands manual hydration of a scheduled generation', () => {
  test('the scan handle still owns the island after hydrate()', async () => {
    setBody('<div data-island="demo" data-client="idle"></div>');
    const element = getElement('[data-island]');

    let cleanupCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          return () => {
            cleanupCalls += 1;
          };
        },
      }),
    });

    const disposeScan = runtime.scan(document);

    await runtime.hydrate(element);
    expect(cleanupCalls).toBe(0);

    disposeScan();
    expect(cleanupCalls).toBe(1);

    runtime.destroy();
    expect(cleanupCalls).toBe(1);
  });

  test('the scan cleanup cancels an adopted hydration in place', async () => {
    setBody('<div data-island="demo" data-client="idle"></div>');
    const element = getElement('[data-island]');

    let initCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => {
        await Promise.resolve();

        return {
          init() {
            initCalls += 1;
          },
        };
      },
    });

    const disposeScan = runtime.scan(document);
    const hydration = runtime.hydrate(element);

    // The host stays connected, so only token invalidation can stop this.
    disposeScan();
    expect(element.isConnected).toBe(true);

    await hydration;
    await settle();

    expect(initCalls).toBe(0);

    runtime.destroy();
  });

  test('hydrate() inherits the scan placement rule', async () => {
    setBody('<div data-island="demo" data-client="idle"></div>');
    const element = getElement('[data-island]');

    let initCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => {
        await Promise.resolve();

        return {
          init() {
            initCalls += 1;
          },
        };
      },
    });

    // The scan handle is never disposed, so the token stays valid throughout:
    // only the adopted placement rule can cancel this hydration.
    runtime.scan(document);
    const hydration = runtime.hydrate(element);

    element.remove();

    await hydration;
    await settle();

    expect(initCalls).toBe(0);

    runtime.destroy();
  });

  test('placement is checked while module resolution is pending', async () => {
    setBody('<div data-island="demo" data-client="idle"></div>');
    const element = getElement('[data-island]');

    let initCalls = 0;
    let releaseModule: (() => void) | undefined;
    const moduleGate = new Promise<void>((resolve) => {
      releaseModule = resolve;
    });

    const runtime = createIslandRuntime({
      resolve: async () => {
        await moduleGate;

        return {
          init() {
            initCalls += 1;
          },
        };
      },
    });

    runtime.scan(document);
    const hydration = runtime.hydrate(element);

    // Let hydration reach the resolver, then remove the host mid-flight. Only
    // the adopted scan placement rule can cancel it now; the rechecks after the
    // module arrives and after getProps both apply it, so either one suffices.
    await settle();
    element.remove();
    releaseModule?.();

    await hydration;
    await settle();

    expect(initCalls).toBe(0);

    runtime.destroy();
  });

  test('an adopted generation still reports failures to onError', async () => {
    setBody('<div data-island="demo" data-client="idle"></div>');
    const element = getElement('[data-island]');

    const errors: unknown[] = [];

    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => {
        await Promise.resolve();
        throw new Error('resolve failed');
      },
    });

    runtime.scan(document);

    // Activating early cancels the scheduled load callback, but the generation
    // is still scan-owned: its origin decides background reporting, so the
    // failure reaches onError exactly once *and* rejects to this caller.
    await expect(runtime.hydrate(element)).rejects.toThrow('resolve failed');
    await settle();

    expect(errors.length).toBe(1);
    expect(firstError(errors).message).toBe('resolve failed');

    runtime.destroy();
  });

  test('a queued visibility callback cannot double-report an adopted failure', async () => {
    setBody('<div data-island="demo" data-client="visible" id="host"></div>');
    const element = getElement('#host');

    // A fake observer that keeps its callback invokable after disconnect(),
    // reproducing the queued-entry delivery Firefox and WebKit allow: per spec
    // disconnect() empties the observation targets, not the pending queue.
    let deliver: (() => void) | undefined;
    let disconnected = false;
    const FakeIntersectionObserver = class {
      constructor(callback: IntersectionObserverCallback) {
        deliver = () => {
          callback(
            [{ isIntersecting: true } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
        };
      }

      disconnect(): void {
        disconnected = true;
      }

      observe(): void {}
    };
    const restoreObserver = replaceGlobal(
      'IntersectionObserver',
      FakeIntersectionObserver as unknown as typeof IntersectionObserver,
    );

    try {
      const errors: unknown[] = [];
      const runtime = createIslandRuntime({
        onError: (error) => {
          errors.push(error);
        },
        resolve: async () => {
          await Promise.resolve();
          throw new Error('resolve failed');
        },
      });

      runtime.scan(document);

      // The application activates the island itself; adoption disconnects the
      // observer and takes over background reporting.
      const hydration = runtime.hydrate(element);
      expect(disconnected).toBe(true);

      // The already-queued callback is delivered anyway.
      deliver?.();

      await expect(hydration).rejects.toThrow('resolve failed');
      await settle();

      expect(errors.length).toBe(1);

      runtime.destroy();
    } finally {
      restoreObserver();
    }
  });

  // The mirror of adoption: once a scanned generation has failed there is
  // nothing left to adopt, so a later direct hydrate() starts a caller-owned
  // generation that reports only through its promise. A scheduled entry left
  // behind by the failed attempt would be adopted instead and send the failure
  // to onError as well. The media variant covers the already-matching path,
  // where an activation firing inside schedule() would leave such an entry.
  for (const [strategy, markup] of [
    ['load', '<div data-island="demo"></div>'],
    [
      'media',
      '<div data-island="demo" data-client="media" data-media="(min-width: 1px)"></div>',
    ],
  ] as const) {
    test(`a direct hydrate after a failed ${strategy} scan stays caller-owned`, async () => {
      setBody(markup);
      const element = getElement('[data-island]');

      const errors: unknown[] = [];

      const runtime = createIslandRuntime({
        onError: (error) => {
          errors.push(error);
        },
        resolve: async () => {
          throw new Error('resolve failed');
        },
      });

      runtime.scan(document);
      await waitFor(() => errors.length === 1);

      await expect(runtime.hydrate(element)).rejects.toThrow('resolve failed');
      await settle();

      expect(errors).toHaveLength(1);

      runtime.destroy();
    });
  }
});

describe('islands dispose(element)', () => {
  test('releases a manual island the scan selector excludes', async () => {
    setBody(
      '<div data-island="auto"></div>' +
        '<div data-island="manual" data-manual></div>',
    );

    const manual = getElement('[data-manual]');

    const inits: string[] = [];
    const cleanups: string[] = [];

    const runtime = createIslandRuntime({
      resolve: async (name) => ({
        init() {
          inits.push(name);

          return () => {
            cleanups.push(name);
          };
        },
      }),
      // The manual-island pattern: an element opts out of scanning so the page
      // decides when it comes up.
      selector: '[data-island]:not([data-manual])',
    });

    const disposeScan = runtime.scan(document.body);
    await runtime.hydrate(manual);
    await waitFor(() => inits.length === 2);

    // scan() never discovered the manual island, so no scan handle can reach
    // it — not even a fresh scan of that very element, which collects nothing
    // because the element does not match the selector.
    runtime.scan(manual)();

    expect(cleanups).toEqual([]);

    // dispose() is the element-scoped release, so it does reach it — and
    // reaches only it. The scanned island beside it stays active, which is the
    // whole point of a targeted release over destroy().
    runtime.dispose(manual);

    expect(cleanups).toEqual(['manual']);

    // The scan handle still owns the generation it discovered, untouched by
    // the disposal next to it.
    disposeScan();

    expect(cleanups).toEqual(['manual', 'auto']);

    runtime.destroy();
  });

  test('disposes a scan generation too, leaving that handle a no-op', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let initCalls = 0;
    let cleanupCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;

          return () => {
            cleanupCalls += 1;
          };
        },
      }),
    });

    const disposeScan = runtime.scan(document.body);
    await waitFor(() => initCalls === 1);

    // Not generation-scoped: dispose() releases whichever generation the
    // element currently has, including one scan() owns.
    runtime.dispose(element);

    expect(cleanupCalls).toBe(1);

    // The scan handle's generation is gone, so calling it cannot run that
    // cleanup a second time.
    disposeScan();

    expect(cleanupCalls).toBe(1);

    runtime.destroy();
  });

  test('a disposed element hydrates again as a fresh generation', async () => {
    setBody('<div data-island="demo"></div>');

    const element = getElement('[data-island="demo"]');

    let initCalls = 0;
    let cleanupCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;

          return () => {
            cleanupCalls += 1;
          };
        },
      }),
    });

    await runtime.hydrate(element);
    runtime.dispose(element);

    expect(cleanupCalls).toBe(1);

    // The generation is released rather than the element blacklisted, so the
    // same host comes back up cleanly.
    await runtime.hydrate(element);

    expect(initCalls).toBe(2);

    runtime.destroy();

    expect(cleanupCalls).toBe(2);
  });

  test('disposing an element with no generation is a no-op', async () => {
    setBody(
      '<div id="live" data-island="live"></div>' +
        '<div id="never" data-island="never"></div>',
    );

    const live = getElement('#live');
    const never = getElement('#never');

    let inits = 0;
    let cleanups = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          inits += 1;

          return () => {
            cleanups += 1;
          };
        },
      }),
    });

    // Only the first island gets a generation; the second is never scanned.
    runtime.scan(live);
    await waitFor(() => inits === 1);

    expect(() => {
      runtime.dispose(never);
    }).not.toThrow();

    // Checked after a settle, not synchronously: an accidental hydration would
    // reach init() only on a later turn.
    await settle();

    // The live island is untouched, and nothing new came up.
    expect(cleanups).toBe(0);
    expect(inits).toBe(1);

    runtime.destroy();
    expect(cleanups).toBe(1);
  });
});
