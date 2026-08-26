import { afterEach, describe, expect, test } from 'vitest';
import { effect, onCleanup, signal } from '../../src/core/index.js';
import { createIslandRuntime } from '../../src/islands/index.js';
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

describe('islands onError (scheduled paths)', () => {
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
          init() {
            return undefined;
          },
        };
      },
    });

    runtime.scan(document);

    await waitFor(() => errors.length > 0);

    const [first] = errors;

    if (!first) {
      throw new Error('Expected a reported error.');
    }

    expect((first.error as Error).message).toBe(
      'Island element is missing a non-empty name.',
    );
    expect(first.name).toBeNull();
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

    const [first] = errors;

    if (!first) {
      throw new Error('Expected a reported error.');
    }

    expect((first.error as Error).message).toBe('resolve failed');
    expect(first.name).toBe('demo');
    expect(first.element).toBe(document.querySelector('[data-island="demo"]'));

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

    expect((errors[0] as Error).message).toBe('init failed');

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
          return undefined;
        },
      }),
    });

    runtime.scan(document);

    await waitFor(() => errors.length > 0);

    const [first] = errors;

    if (!first) {
      throw new Error('Expected a reported error.');
    }

    expect((first.error as Error).message).toBe('getProps failed');
    expect(first.name).toBe('demo');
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
        init() {
          return undefined;
        },
      }),
    });

    runtime.scan(document);

    await waitFor(() => errors.length > 0);

    const [first] = errors;

    if (!first) {
      throw new Error('Expected a reported error.');
    }

    expect((first.error as Error).message).toBe('getName failed');
    expect(first.name).toBeNull();

    runtime.destroy();
  });

  test('routes a throwing getStrategy to onError synchronously during start', async () => {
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
        init() {
          return undefined;
        },
      }),
    });

    // getStrategy is read synchronously while scheduling, so the failure is
    // reported during scan() rather than on a later turn.
    runtime.scan(document);

    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe('getStrategy failed');

    runtime.destroy();
  });

  test('direct hydrate rejects for a missing name without invoking onError or resolve', async () => {
    setBody('<div data-island></div>');

    const element = document.querySelector('[data-island]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

    let onErrorCalls = 0;
    let resolveCalls = 0;

    const runtime = createIslandRuntime({
      onError: () => {
        onErrorCalls += 1;
      },
      resolve: async () => {
        resolveCalls += 1;

        return {
          init() {
            return undefined;
          },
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

    const element = document.querySelector('[data-island="demo"]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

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

    const element = document.querySelector('[data-island="demo"]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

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

    const element = document.querySelector('[data-island="demo"]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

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

    const element = document.querySelector('[data-island="demo"]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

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

    const element = document.querySelector('[data-island]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

    await runtime.hydrate(element);

    expect(initialized).toEqual(['default-function']);

    runtime.destroy();
  });

  test('rejects default object island modules', async () => {
    setBody('<div data-island="default-object"></div>');

    const element = document.querySelector('[data-island]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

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
});

describe('islands activation strategies', () => {
  test('visible: hydrates only once the element is scrolled into view', async () => {
    setBody(
      '<div style="height: 5000px"></div>' +
        '<div data-island="demo" data-client="visible">below the fold</div>',
    );

    const element = document.querySelector('[data-island="demo"]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

    let initCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;
          return undefined;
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
          return undefined;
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
          return undefined;
        },
      }),
    });

    const cleanup = runtime.scan(document);

    await settle();
    expect(initCalls).toBe(0);

    // Cleanup must detach the media-query listener without hydrating.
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
            return undefined;
          },
        }),
      });

      runtime.scan(document);

      // A change listener is registered while the query does not yet match.
      expect(media.state.added).toBe(1);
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
            return undefined;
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
          return undefined;
        },
      }),
    });

    runtime.scan(document);

    await waitFor(() => initCalls === 1, 2000);
    expect(initCalls).toBe(1);

    runtime.destroy();
  });

  test('idle: cleanup cancels the scheduled activation', async () => {
    setBody('<div data-island="demo" data-client="idle"></div>');

    let initCalls = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          initCalls += 1;
          return undefined;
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
        init() {
          return undefined;
        },
      }),
    });

    runtime.scan(document);

    expect(mediaReads).toBe(0);

    runtime.destroy();
  });
});

describe('islands onError (additional cases)', () => {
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
        init() {
          return undefined;
        },
      }),
    });

    // getMediaQuery is read synchronously while scheduling a media island.
    runtime.scan(document);

    expect(errors).toHaveLength(1);
    expect(firstError(errors).message).toBe('getMediaQuery failed');

    runtime.destroy();
  });

  test('defaults onError to console.error', async () => {
    setBody('<div data-island="demo"></div>');

    const calls: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => {
      calls.push(args[0]);
    };

    try {
      const runtime = createIslandRuntime({
        resolve: async () => {
          throw new Error('resolve failed');
        },
      });

      runtime.scan(document);

      await waitFor(() => calls.length > 0);
      expect(firstError(calls).message).toBe('resolve failed');

      runtime.destroy();
    } finally {
      console.error = original;
    }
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

    const element = document.querySelector('[data-island="demo"]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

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

    const element = document.querySelector('[data-island="demo"]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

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

    const element = document.querySelector('[data-island="demo"]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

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

    const element = document.querySelector('[data-island="demo"]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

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

    const element = document.querySelector('[data-island="demo"]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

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

    const first = runtime.hydrate(element);
    const second = runtime.hydrate(element);

    await waitFor(() => resolveCalls === 1);
    expect(resolveCalls).toBe(1);

    releaseModule({
      init() {
        initCalls += 1;
      },
    });

    await Promise.all([first, second]);
    expect(resolveCalls).toBe(1);
    expect(initCalls).toBe(1);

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

  test('rescanning a hydrated island neither reinitializes nor double-cleans it', async () => {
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

    const firstDispose = runtime.scan(document);
    await waitFor(() => initCalls === 1);

    const secondDispose = runtime.scan(document);
    await settle();
    expect(initCalls).toBe(1);

    secondDispose();
    expect(cleanupCalls).toBe(1);

    firstDispose();
    expect(cleanupCalls).toBe(1);
  });

  test('stale scan cleanup does not dispose a newer generation', async () => {
    setBody('<div data-island="demo"></div>');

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

    disposeFirst();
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

    const element = document.querySelector('[data-island="demo"]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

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

  test('a synchronously-activated island can be retried by a later scan', async () => {
    // A matching media island activates on the next task. The bug this guards
    // against left a stale scheduled entry so a rescan never retried.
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
              return undefined;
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

    const element = document.querySelector('[data-island="demo"]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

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

  test('destroy disposes every island even when one cleanup throws', async () => {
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
    document.querySelector('#typo')?.setAttribute('data-client', 'load');
    document.querySelector('#empty')?.removeAttribute('data-client');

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

    const element = document.querySelector('[data-island="demo"]');

    if (!element) {
      throw new Error('Expected the island element to exist.');
    }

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
