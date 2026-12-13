import { describe, expect, test } from 'vitest';
import { effect, memo, root, signal } from '../../src/core/index.js';
import type { Accessor, Cleanup } from '../../src/core/types.js';
import { each, enhance, mount, on, text, when } from '../../src/dom/index.js';
import { createIslandRuntime } from '../../src/islands/index.js';
import { gc, isCollected } from './gc.js';

interface FakeDom {
  childCount: () => number;
  document: Pick<Document, 'createComment'>;
  node: (payload?: object, nodeType?: number) => Node;
  parent: Node;
}

function createFakeDom(): FakeDom {
  const children: Node[] = [];

  const node = (payload?: object, nodeType = 1): Node => {
    const fake = {
      childNodes: [] as Node[],
      nodeType,
      payload,
      remove: () => {
        const index = children.indexOf(fake as unknown as Node);

        if (index >= 0) {
          children.splice(index, 1);
        }
      },
    };

    return fake as unknown as Node;
  };

  const parent = {
    childNodes: children,
    insertBefore: (child: Node, reference: Node | null) => {
      const currentIndex = children.indexOf(child);

      if (currentIndex >= 0) {
        children.splice(currentIndex, 1);
      }

      const referenceIndex =
        reference === null ? -1 : children.indexOf(reference);
      children.splice(
        referenceIndex < 0 ? children.length : referenceIndex,
        0,
        child,
      );

      return child;
    },
    nodeType: 1,
  } as unknown as Node;

  return {
    childCount: () => children.length,
    document: {
      createComment: () => node(undefined, 8) as Comment,
    },
    node,
    parent,
  };
}

function withFakeDocument<Result>(
  fakeDocument: Pick<Document, 'createComment'>,
  run: () => Result,
): Result {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: fakeDocument,
  });

  try {
    return run();
  } finally {
    if (previous) {
      Object.defineProperty(globalThis, 'document', previous);
    } else {
      Reflect.deleteProperty(globalThis, 'document');
    }
  }
}

function createFakeIsland(): Element & ParentNode {
  return {
    getAttribute: (name: string) =>
      name === 'data-island' ? 'retention-test' : null,
    matches: () => true,
    nodeType: 1,
    querySelectorAll: () => [],
  } as unknown as Element & ParentNode;
}

// Probe factories for the suite below. They live at module scope on purpose:
// building the object graph inside a test body lets the test's own closure
// context pin the token regardless of what the library holds, which reports a
// leak that is not there. Each factory returns the handle to retain plus a
// WeakRef to something only the library could still be holding.

interface Payload {
  kind: string;
}

// A cleanup/listener that genuinely captures `payload` without the capture
// being optimized away.
function capturing(kind: string): { fn: () => void; ref: WeakRef<object> } {
  const payload: Payload = { kind };

  return {
    fn: () => {
      if (payload.kind === '') {
        throw new Error('unreachable');
      }
    },
    ref: new WeakRef(payload),
  };
}

function probeRootDisposer(): { handle: Cleanup; ref: WeakRef<object> } {
  const { fn, ref } = capturing('root-setup');
  const dispose = root((disposeRoot) => {
    fn();
    return disposeRoot;
  });

  dispose();

  return { handle: dispose, ref };
}

function probeEffectStop(): { handle: Cleanup; ref: WeakRef<object> } {
  const { fn, ref } = capturing('effect-body');
  const [count] = signal(0);
  const stop = effect(() => {
    count();
    fn();
  });

  stop();

  return { handle: stop, ref };
}

function probeTextBinding(): { handle: Cleanup; ref: WeakRef<object> } {
  const node = { textContent: '' } as unknown as Node;
  const [value] = signal('bound');
  const stop = text(node, value);

  stop();

  return { handle: stop, ref: new WeakRef(node as object) };
}

function probeEnhanceSetupCleanup(): { handle: Cleanup; ref: WeakRef<object> } {
  const { fn, ref } = capturing('enhance-setup-cleanup');
  const element = { nodeType: 1 } as unknown as ParentNode;
  const cleanup = enhance(element, () => fn);

  cleanup();

  return { handle: cleanup, ref };
}

function probeEnhanceRootElement(): { handle: Cleanup; ref: WeakRef<object> } {
  const element = { nodeType: 1 } as unknown as ParentNode;
  // Setup registers nothing and returns nothing: the element must still be
  // released, because the handle used to reach it through its own scope chain.
  const cleanup = enhance(element, () => undefined);

  cleanup();

  return { handle: cleanup, ref: new WeakRef(element as object) };
}

function probeMountRootElement(): { handle: Cleanup; ref: WeakRef<object> } {
  const element = {
    nodeType: 1,
    replaceChildren: () => undefined,
  } as unknown as ParentNode & { replaceChildren(): void };
  const cleanup = mount(element, () => undefined);

  cleanup();

  return { handle: cleanup, ref: new WeakRef(element as object) };
}

function probeOnTarget(): { handle: Cleanup; ref: WeakRef<object> } {
  const target = new EventTarget();
  const cleanup = on(target, 'ping', () => undefined);

  cleanup();

  return { handle: cleanup, ref: new WeakRef(target) };
}

function probeOnListener(): { handle: Cleanup; ref: WeakRef<object> } {
  const { fn, ref } = capturing('listener');
  const target = new EventTarget();
  const cleanup = on(target, 'ping', fn);

  cleanup();

  return { handle: cleanup, ref };
}

function probeDisposedMemo(): {
  handle: Accessor<number>;
  ref: WeakRef<object>;
} {
  const { fn, ref } = capturing('memo-computation');
  let read!: Accessor<number>;
  const dispose = root((disposeRoot) => {
    read = memo(() => {
      fn();
      return 42;
    });
    return disposeRoot;
  });

  read();
  dispose();

  return { handle: read, ref };
}

// A memo whose first computation disposes its own owner. Left unread on
// purpose: the computation has to run inside the reader below, so the memo
// disposes itself while that read is still in flight.
function selfDisposingMemo(): Accessor<number> {
  let read!: Accessor<number>;

  root((dispose) => {
    read = memo(() => {
      dispose();
      return 7;
    });
    return dispose;
  });

  return read;
}

// An ownerless effect reading only that memo, with its stop handle dropped.
// Nothing but the memo's own subscriber set could keep the effect reachable —
// so this, not the cached-value check, is what proves the memo really stayed
// disposed instead of being written back to 'clean' by its own recompute.
function probeSelfDisposedMemoSubscriber(): {
  handle: Accessor<number>;
  ref: WeakRef<object>;
} {
  const read = selfDisposingMemo();
  const { fn, ref } = capturing('ownerless-subscriber');

  effect(() => {
    read();
    fn();
  });

  return { handle: read, ref };
}

// Same hazard reached through dependency validation instead of a direct read:
// an upstream memo disposes the owner it shares with the downstream one, while
// the downstream memo is mid-validation. If that path writes 'clean' back, the
// reader below gets subscribed to a dead memo and pinned by it.
function probeUpstreamDisposedMemoSubscriber(): {
  handle: Accessor<number>;
  ref: WeakRef<object>;
} {
  const [tick, setTick] = signal(0);
  let downstream!: Accessor<number>;

  root((dispose) => {
    const upstream = memo(() => {
      const value = tick();

      if (value > 0) {
        dispose();
      }

      return 5; // unchanged, so validation reports "no change"
    });

    downstream = memo(() => upstream() + 100);
    return dispose;
  });

  downstream();
  setTick(1); // marks downstream 'check'; disposal happens on the next read

  const { fn, ref } = capturing('upstream-disposed-subscriber');

  effect(() => {
    downstream();
    fn();
  });

  return { handle: downstream, ref };
}

// A module-scope source standing in for application state that outlives every
// subscriber, such as a store. Disposal must remove a node from its subscriber
// set: a disposed effect or memo left there stays reachable for as long as the
// source lives, and so does everything that node still holds. Like every probe
// in this file, these observe retention under Node/V8 with --expose-gc; they
// say nothing about stopped work, which the ordinary lifecycle tests cover.
const [longLivedSource] = signal(0);

function probeLongLivedSourceEffect(): {
  handle: Accessor<number>;
  ref: WeakRef<object>;
} {
  const { fn, ref } = capturing('long-lived-source-effect');
  const stop = effect(() => {
    longLivedSource();
    fn();
  });

  stop();

  return { handle: longLivedSource, ref };
}

// A disposed memo keeps its cached value for read-after-dispose, but only for
// as long as its own accessor is reachable. With the accessor dropped, a
// source that outlives the memo must not keep that value alive.
function probeLongLivedSourceMemo(): {
  handle: Accessor<number>;
  ref: WeakRef<object>;
} {
  let ref!: WeakRef<object>;
  const dispose = root((disposeRoot) => {
    const read = memo(() => {
      const cached = { tick: longLivedSource() };
      ref = new WeakRef(cached);
      return cached;
    });

    read();
    return disposeRoot;
  });

  dispose();

  return { handle: longLivedSource, ref };
}

interface ListItem {
  id: number;
  label: string;
}

function initialList(): ListItem[] {
  return [{ id: 1, label: 'first' }];
}

function replacementList(): ListItem[] {
  return [{ id: 1, label: 'second' }];
}

function itemKey(item: ListItem): number {
  return item.id;
}

function rendererFor(dom: FakeDom): () => Node {
  return () => dom.node();
}

function firstItemRef(list: readonly ListItem[]): WeakRef<object> {
  return new WeakRef(list[0] as object);
}

// The region stays LIVE: the runtime's own row bookkeeping and render thunk
// must not keep an old item after a replacement takes that key.
// `rendererFor()` deliberately ignores the item accessor, isolating the
// runtime's row signal/setter bookkeeping from renderer-created references.
function probeEachSupersededItem(): {
  handle: [Cleanup, Cleanup];
  ref: WeakRef<object>;
} {
  const dom = createFakeDom();

  return withFakeDocument(dom.document, () => {
    const [items, setItems] = signal<ListItem[]>(initialList());
    const ref = firstItemRef(items());
    let cleanup!: Cleanup;
    const disposeOwner = root((dispose) => {
      cleanup = each(dom.parent, items, itemKey, rendererFor(dom));
      return dispose;
    });

    setItems(replacementList());

    return { handle: [cleanup, disposeOwner], ref };
  });
}

// Only the resolver captures the payload, so it stays reachable exactly as
// long as something keeps the runtime's options. An app may drop a runtime
// while it still holds scan handles it has already called.
function probeCalledScanRuntime(): { handle: Cleanup; ref: WeakRef<object> } {
  const { fn, ref } = capturing('scan-runtime');
  const runtime = createIslandRuntime({
    resolve: async () => {
      fn();
      return { init: () => undefined };
    },
  });
  const handle = runtime.scan(createFakeIsland());

  handle();
  runtime.destroy();

  return { handle, ref };
}

// Every GC probe in the unit project — here, in islands-token-leak.test.ts,
// and in owner-detach.test.ts — skips when gc is missing, so a lost
// --expose-gc flag would turn them all into skips on a green run. The unit
// project always forks with that flag (vitest.config.ts), so its absence is a
// harness failure and fails here.
test('the unit project exposes gc to the retention probes', () => {
  expect(typeof gc).toBe('function');
});

// A cleanup that has already run — directly or through its owner — must not
// keep the disposed callback, listener, accessor, or DOM target reachable.
// Regressing is easy: writing one of these closures inline again lets it share
// a retained lexical context with the very things disposal was meant to free.
describe('lifecycle retention boundaries', () => {
  const cases: [string, () => { handle: unknown; ref: WeakRef<object> }][] = [
    ['a called root() disposer releases its setup callback', probeRootDisposer],
    ['a stopped effect() releases its body', probeEffectStop],
    ['a stopped text() binding releases its node', probeTextBinding],
    [
      'a called enhance() handle releases the setup cleanup',
      probeEnhanceSetupCleanup,
    ],
    [
      'a called enhance() handle releases the root element',
      probeEnhanceRootElement,
    ],
    [
      'a called mount() handle releases the root element',
      probeMountRootElement,
    ],
    ['a called on() cleanup releases its target', probeOnTarget],
    ['a called on() cleanup releases its listener', probeOnListener],
    [
      'a disposed memo() releases its computation through a retained accessor',
      probeDisposedMemo,
    ],
    [
      'a memo disposed mid-read does not subscribe the reader that triggered it',
      probeSelfDisposedMemoSubscriber,
    ],
    [
      'a memo disposed by an upstream memo does not subscribe its reader',
      probeUpstreamDisposedMemoSubscriber,
    ],
    [
      'a disposed effect is not retained by a long-lived source',
      probeLongLivedSourceEffect,
    ],
    [
      'a disposed memo does not pin its cached value on a long-lived source',
      probeLongLivedSourceMemo,
    ],
    [
      'a live each() row releases a superseded same-key item from its own bookkeeping',
      probeEachSupersededItem,
    ],
    [
      'a called scan() handle releases its runtime and the resolver it was given',
      probeCalledScanRuntime,
    ],
  ];

  for (const [name, probe] of cases) {
    test.skipIf(typeof gc !== 'function')(name, async () => {
      const { handle, ref } = probe();

      expect(await isCollected(ref)).toBe(true);
      // Keep the handle observably reachable past the assertion, so the probe
      // cannot pass merely because the handle itself was collected.
      expect(handle).toBeDefined();
    });
  }
});

describe('retained cleanup handles', () => {
  test.skipIf(typeof gc !== 'function')(
    'a retained when() handle does not pin a branch after owner disposal',
    async () => {
      let cleanup!: Cleanup;

      const ref = (() => {
        const dom = createFakeDom();

        return withFakeDocument(dom.document, () => {
          const token = { region: 'when' };
          const disposeOwner = root((dispose) => {
            cleanup = when(dom.parent, true, () => dom.node(token));
            return dispose;
          });

          disposeOwner();
          expect(dom.childCount()).toBe(0);
          return new WeakRef(token);
        });
      })();

      expect(await isCollected(ref)).toBe(true);
      expect(() => cleanup()).not.toThrow();
    },
  );

  test.skipIf(typeof gc !== 'function')(
    'an explicitly called when() handle releases render-captured data',
    async () => {
      let cleanup!: Cleanup;

      const ref = (() => {
        const dom = createFakeDom();

        return withFakeDocument(dom.document, () => {
          const token = { region: 'standalone-when' };
          cleanup = when(dom.parent, true, () => dom.node(token));
          cleanup();
          expect(dom.childCount()).toBe(0);
          return new WeakRef(token);
        });
      })();

      expect(await isCollected(ref)).toBe(true);
      expect(() => cleanup()).not.toThrow();
    },
  );

  test.skipIf(typeof gc !== 'function')(
    'a retained each() handle does not pin rows after owner disposal',
    async () => {
      let cleanup!: Cleanup;

      const ref = (() => {
        const dom = createFakeDom();

        return withFakeDocument(dom.document, () => {
          const item = { id: 1 };
          const disposeOwner = root((dispose) => {
            cleanup = each(
              dom.parent,
              [item],
              (value) => value.id,
              (value) => dom.node(value()),
            );
            return dispose;
          });

          disposeOwner();
          expect(dom.childCount()).toBe(0);
          return new WeakRef(item);
        });
      })();

      expect(await isCollected(ref)).toBe(true);
      expect(() => cleanup()).not.toThrow();
    },
  );

  test.skipIf(typeof gc !== 'function')(
    'a called scan cleanup does not pin discovered elements',
    async () => {
      const runtime = createIslandRuntime({
        resolve: async () => ({ init: () => undefined }),
      });
      let cleanup!: Cleanup;

      const ref = (() => {
        const element = createFakeIsland();
        cleanup = runtime.scan(element);
        cleanup();
        return new WeakRef(element);
      })();

      expect(await isCollected(ref)).toBe(true);
      // Keep the handle and the runtime reachable past the check, so the probe
      // cannot pass merely because they were collected too.
      expect(typeof cleanup).toBe('function');
      expect(typeof runtime.destroy).toBe('function');
    },
  );

  test.skipIf(typeof gc !== 'function')(
    'destroy() releases elements captured by retained scan handles',
    async () => {
      const runtime = createIslandRuntime({
        resolve: async () => ({ init: () => undefined }),
      });
      let cleanup!: Cleanup;

      const ref = (() => {
        const element = createFakeIsland();
        cleanup = runtime.scan(element);
        runtime.destroy();
        return new WeakRef(element);
      })();

      expect(await isCollected(ref)).toBe(true);
      expect(() => cleanup()).not.toThrow();
    },
  );
});
