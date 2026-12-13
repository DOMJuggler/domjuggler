// Gating reachability check for cleanup handles, run against the BUILT output.
//
// The property: once a cleanup has run, retaining that cleanup function must
// not retain the callback, listener, accessor, or DOM target it tore down.
// The library gets this by building long-lived closures in module-scope
// factories, so a handle's scope chain holds only a small state shell instead
// of the setup scope it came from.
//
// This is checked here, on the artifact, rather than only in Vitest, because
// the invariant is about closure allocation: a bundler or minifier that
// inlines those factories back into their callers would silently restore the
// retention while every source-level test still passed. Both bundles are
// exercised — the split entries and the independently bundled standalone
// file, which is a separate build and can regress on its own.
//
// Requires --expose-gc. Collection is retried on a bounded loop rather than
// assumed after one gc() call.

if (typeof globalThis.gc !== 'function') {
  console.error(
    '\nretention check needs --expose-gc:\n  node --expose-gc scripts/check-retention.mjs\n',
  );
  process.exit(1);
}

const forceGc = /** @type {() => void} */ (globalThis.gc);

// Resolved as a URL, not via pathname: round-tripping through pathToFileURL()
// re-encodes an already-encoded path, so a clone under a directory with a
// space would resolve to %2520 and fail to import.
/** @param {string} path */
const distUrl = (path) => new URL(path, import.meta.url).href;

/** @param {WeakRef<object>} ref */
async function isCollected(ref) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
    forceGc();

    if (ref.deref() === undefined) {
      return true;
    }
  }

  return false;
}

// A callback that genuinely captures `payload`, so the capture cannot be
// optimized away as dead code.
/** @param {string} kind */
function capturing(kind) {
  const payload = { kind };

  return {
    fn: () => {
      if (payload.kind === '') {
        throw new Error('unreachable');
      }
    },
    ref: new WeakRef(payload),
  };
}

// Minimal stand-in DOM. The runtime only needs node identity, insertion, and
// removal here; using real elements would require a browser without testing
// anything extra about closure allocation.
function createFakeDom() {
  const children = [];

  const node = (nodeType = 1) => {
    const fake = {
      childNodes: [],
      nodeType,
      remove: () => {
        const index = children.indexOf(fake);

        if (index >= 0) {
          children.splice(index, 1);
        }
      },
    };

    return fake;
  };

  const parent = {
    childNodes: children,
    insertBefore: (child, reference) => {
      const current = children.indexOf(child);

      if (current >= 0) {
        children.splice(current, 1);
      }

      const at = reference === null ? -1 : children.indexOf(reference);
      children.splice(at < 0 ? children.length : at, 0, child);

      return child;
    },
    nodeType: 1,
  };

  return { document: { createComment: () => node(8) }, node, parent };
}

/** @param {{ createComment: () => unknown }} fakeDocument */
function installFakeDocument(fakeDocument) {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: fakeDocument,
  });
}

function initialList() {
  return [{ id: 1, label: 'first' }];
}

function replacementList() {
  return [{ id: 1, label: 'second' }];
}

/** @param {{ id: number }} item */
function itemKey(item) {
  return item.id;
}

/** @param {ReturnType<typeof createFakeDom>} dom */
function rendererFor(dom) {
  return () => dom.node();
}

/** @param {readonly object[]} list */
function firstItemRef(list) {
  return new WeakRef(list[0]);
}

// An island host that scan() discovers as its own root, as in the unit suite.
// A helper schedules the islands in a plain loop and a module-scope factory
// builds the handle, so no closure next to the handle captures that root or
// the runtime. A minifier that inlined either back into scan() could let a
// retained scan() handle pin the scanned subtree or the whole runtime.
function createFakeIsland() {
  return {
    getAttribute: (name) => (name === 'data-island' ? 'retention' : null),
    matches: () => true,
    nodeType: 1,
    querySelectorAll: () => [],
  };
}

function resolveIsland() {
  return Promise.resolve({ init: () => undefined });
}

// Each probe returns the handle to keep reachable plus a WeakRef to something
// only the library could still be holding. Probes are functions (not inline
// blocks) so the checker's own scope cannot pin the payload and report a leak
// that is not there.
/**
 * @param {Record<string, any>} api
 * @returns {Array<[string, () => { handle: unknown, ref: WeakRef<object> }]>}
 */
function buildProbes(api) {
  const {
    createIslandRuntime,
    each,
    effect,
    enhance,
    memo,
    mount,
    on,
    root,
    signal,
    text,
  } = api;

  return [
    [
      'root() releases its setup callback',
      () => {
        const { fn, ref } = capturing('root-setup');
        const dispose = root((disposeRoot) => {
          fn();
          return disposeRoot;
        });
        dispose();
        return { handle: dispose, ref };
      },
    ],
    [
      'effect() releases its body',
      () => {
        const { fn, ref } = capturing('effect-body');
        const [count] = signal(0);
        const stop = effect(() => {
          count();
          fn();
        });
        stop();
        return { handle: stop, ref };
      },
    ],
    [
      'text() releases its bound node',
      () => {
        const node = { textContent: '' };
        const [value] = signal('bound');
        const stop = text(node, value);
        stop();
        return { handle: stop, ref: new WeakRef(node) };
      },
    ],
    [
      'enhance() releases its setup cleanup',
      () => {
        const { fn, ref } = capturing('enhance-cleanup');
        const element = { nodeType: 1 };
        const cleanup = enhance(element, () => fn);
        cleanup();
        return { handle: cleanup, ref };
      },
    ],
    [
      'enhance() releases its root element',
      () => {
        const element = { nodeType: 1 };
        const cleanup = enhance(element, () => undefined);
        cleanup();
        return { handle: cleanup, ref: new WeakRef(element) };
      },
    ],
    [
      'mount() releases its root element',
      () => {
        const element = { nodeType: 1, replaceChildren: () => undefined };
        const cleanup = mount(element, () => undefined);
        cleanup();
        return { handle: cleanup, ref: new WeakRef(element) };
      },
    ],
    [
      'on() releases its target',
      () => {
        const target = new EventTarget();
        const cleanup = on(target, 'ping', () => undefined);
        cleanup();
        return { handle: cleanup, ref: new WeakRef(target) };
      },
    ],
    [
      'on() releases its listener',
      () => {
        const { fn, ref } = capturing('listener');
        const target = new EventTarget();
        const cleanup = on(target, 'ping', fn);
        cleanup();
        return { handle: cleanup, ref };
      },
    ],
    [
      'a disposed memo() releases its computation',
      () => {
        const { fn, ref } = capturing('memo-computation');
        /** @type {(() => number) | undefined} */
        let read;
        const dispose = root((disposeRoot) => {
          read = memo(() => {
            fn();
            return 42;
          });
          return disposeRoot;
        });
        read?.();
        dispose();
        return { handle: read, ref };
      },
    ],
    [
      'a memo disposed mid-read does not subscribe its reader',
      () => {
        const { fn, ref } = capturing('ownerless-subscriber');
        /** @type {(() => number) | undefined} */
        let read;
        root((disposeRoot) => {
          read = memo(() => {
            disposeRoot();
            return 7;
          });
          return disposeRoot;
        });

        // First computation runs inside this ownerless effect, whose stop
        // handle is dropped: only the memo's subscriber set could keep it.
        effect(() => {
          read?.();
          fn();
        });

        return { handle: read, ref };
      },
    ],
    [
      'a memo disposed by an upstream memo does not subscribe its reader',
      () => {
        const { fn, ref } = capturing('upstream-disposed-subscriber');
        const [tick, setTick] = signal(0);
        /** @type {(() => number) | undefined} */
        let downstream;

        root((disposeRoot) => {
          const upstream = memo(() => {
            const value = tick();

            if (value > 0) {
              disposeRoot();
            }

            return 5; // unchanged, so validation reports "no change"
          });

          downstream = memo(() => upstream() + 100);
          return disposeRoot;
        });

        downstream?.();
        setTick(1); // marks downstream 'check'; disposal lands on the next read

        effect(() => {
          downstream?.();
          fn();
        });

        return { handle: downstream, ref };
      },
    ],
    [
      'a live each() row releases a superseded same-key item',
      () => {
        const dom = createFakeDom();
        installFakeDocument(dom.document);

        const [items, setItems] = signal(initialList());
        const ref = firstItemRef(items());
        /** @type {(() => void) | undefined} */
        let cleanup;
        const disposeOwner = root((dispose) => {
          cleanup = each(dom.parent, items, itemKey, rendererFor(dom));
          return dispose;
        });

        // The region stays live: this is the runtime's own bookkeeping, not a
        // renderer that deliberately closed over the item.
        setItems(replacementList());

        return { handle: [cleanup, disposeOwner], ref };
      },
    ],
    [
      'scan() releases its scanned root',
      () => {
        const runtime = createIslandRuntime({ resolve: resolveIsland });
        const element = createFakeIsland();
        const cleanup = runtime.scan(element);
        cleanup();
        return { handle: [cleanup, runtime], ref: new WeakRef(element) };
      },
    ],
    [
      'destroy() releases the root of an uncalled scan() handle',
      () => {
        const runtime = createIslandRuntime({ resolve: resolveIsland });
        const element = createFakeIsland();
        const cleanup = runtime.scan(element);
        runtime.destroy();
        return { handle: [cleanup, runtime], ref: new WeakRef(element) };
      },
    ],
    [
      'a called scan() handle releases its runtime and its resolver',
      () => {
        // Only the resolver captures the payload. The handle alone is kept.
        const { fn, ref } = capturing('scan-runtime');
        const runtime = createIslandRuntime({
          resolve: () => {
            fn();
            return resolveIsland();
          },
        });
        const cleanup = runtime.scan(createFakeIsland());
        cleanup();
        runtime.destroy();
        return { handle: cleanup, ref };
      },
    ],
  ];
}

/**
 * @param {string} label
 * @param {Record<string, any>} api
 * @returns {Promise<string[]>}
 */
async function checkBundle(label, api) {
  const probes = buildProbes(api);
  /** @type {unknown[]} */
  const held = [];
  /** @type {string[]} */
  const failures = [];

  console.log(`\n  ${label}`);

  for (const [name, probe] of probes) {
    const { handle, ref } = probe();
    held.push(handle);

    const collected = await isCollected(ref);

    if (collected) {
      console.log(`    ✓ ${name}`);
    } else {
      console.error(`    ✗ ${name} — still reachable from the retained handle`);
      failures.push(name);
    }
  }

  // Keep every handle reachable past its own assertion, so a probe cannot pass
  // merely because the handle itself was collected.
  for (const handle of held) {
    if (handle === undefined || handle === null) {
      throw new Error('a retained handle went missing mid-check');
    }
  }

  return failures;
}

console.log('\nretained cleanup handle reachability (built output)');

const core = await import(distUrl('../dist/core.js'));
const dom = await import(distUrl('../dist/dom.js'));
const islands = await import(distUrl('../dist/islands.js'));
const standalone = await import(distUrl('../dist/standalone/domjuggler.js'));

const failures = [
  ...(await checkBundle('dist/core.js + dist/dom.js + dist/islands.js', {
    ...core,
    ...dom,
    ...islands,
  })),
  ...(await checkBundle('dist/standalone/domjuggler.js', standalone)),
];

if (failures.length > 0) {
  console.error(
    `\n${failures.length} retained handle(s) still pin what they disposed.`,
  );
  console.error(
    'Two shapes cause this. A closure that outlives its setup scope must be\n' +
      'built by a module-scope factory — inlining it shares the setup context\n' +
      'and restores the retention (see src/core/root.ts). A field that outlives\n' +
      'what it points at must be cleared on disposal (see MemoNode.fn in\n' +
      'src/internal/graph.ts, and the row bookkeeping in src/dom/each.ts).\n',
  );
  process.exit(1);
}

console.log('\n  ✓ all handles released in both bundles\n');
