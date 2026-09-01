import type { Cleanup } from '../core/types.js';
import { runAll } from '../internal/error-sink.js';
import { runInNeutralContext } from '../internal/execution-context.js';
import { noop, observePromiseLikeResult } from '../internal/utils.js';
import { parseJsonAttribute } from './props.js';
import { collectIslands } from './scan.js';
import { isActivationStrategy, scheduleHydration } from './strategies.js';
import type {
  IslandActivationStrategy,
  IslandInit,
  IslandRuntime,
  IslandRuntimeOptions,
} from './types.js';

// Extracts the `init` function from a supported module shape.
// Supports: { init } and { default: init }.
// Returns null if no valid init function is found.
function normalizeIslandInit<Props>(
  moduleValue: unknown,
): IslandInit<Props> | null {
  if (
    !moduleValue ||
    (typeof moduleValue !== 'object' && typeof moduleValue !== 'function')
  ) {
    return null;
  }

  const moduleRecord = moduleValue as {
    default?: unknown;
    init?: unknown;
  };

  if (typeof moduleRecord.init === 'function') {
    return moduleRecord.init as IslandInit<Props>;
  }

  const defaultValue = moduleRecord.default;

  if (typeof defaultValue === 'function') {
    return defaultValue as IslandInit<Props>;
  }

  return null;
}

// Module-scope factory: the active map retains this wrapper for the island's
// lifetime, so keep its closure limited to the user cleanup. Normal disposal
// and reentrant stale completion then receive the same neutral tracking and
// owner context.
function neutralCleanupFor(cleanup: Cleanup): Cleanup {
  return () => runInNeutralContext(cleanup);
}

const DOCUMENT_FRAGMENT_NODE = 11;

// True only for an ordinary DocumentFragment, never a ShadowRoot.
//
// The distinction is the whole point. An ordinary fragment empties when it is
// inserted — its children move out — so it stops containing them and cannot go
// on vouching for them. A ShadowRoot never empties: inserting the shadow host
// leaves the shadow children exactly where they are, so the root would keep
// vouching for an island long after the host was removed from the document.
//
// Detected by the `host` property rather than `instanceof ShadowRoot`, which is
// realm-bound (it would miss a shadow root from another window) and undefined
// in the non-DOM environments the unit tests run in.
function isPlainDocumentFragment(root: ParentNode): boolean {
  return root.nodeType === DOCUMENT_FRAGMENT_NODE && !('host' in root);
}

// The placement rule for one scanned generation.
//
// `root` is the subtree scan() discovered the element in. Containment alone
// cannot be the test: a removed subtree still contains its descendants, so a
// route root that was connected when scanned and has since been removed would
// keep hydrating its islands off-DOM.
//
// `allowDetached` narrows the exception to the one case that needs it and can
// be trusted to close itself: an ordinary DocumentFragment. No state is sampled
// and no history is inferred — such a fragment is never connected, and once
// inserted it no longer contains anything, so the connected test takes over on
// its own. Scanning a detached plain element or a shadow root is not covered:
// insert it first, or hydrate() its islands directly.
interface ScanPlacement {
  allowDetached: boolean;
  root: ParentNode;
}

// A scheduled host can leave the DOM before its module resolves: a parent
// island calling mount(), a route swap, or a plain remove(). Hydration is
// cancelled unless the element is still placed.
//
// Connected is the general test — it also covers an island moved elsewhere in
// the page, and one inside an attached shadow root that document.contains()
// would not see. Containment within the scanning root is accepted only for an
// ordinary DocumentFragment (see isPlainDocumentFragment above), which is what
// keeps a scanned fragment hydratable before it is inserted.
//
// A generation with no placement is caller-owned and unconditionally placed:
// direct hydrate() names its element, so building it off-DOM and inserting it
// later is the caller's business.
function isStillPlaced(
  element: Element,
  placement: ScanPlacement | undefined,
): boolean {
  if (placement === undefined) {
    return true;
  }

  return (
    element.isConnected ||
    (placement.allowDetached && placement.root.contains(element))
  );
}

function requireActivationStrategy(value: unknown): IslandActivationStrategy {
  if (isActivationStrategy(value)) {
    return value;
  }

  throw new Error(
    `Unknown island activation strategy ${JSON.stringify(value)} — ` +
      'expected "load", "idle", "visible", or "media".',
  );
}

/**
 * Creates an island runtime that discovers, schedules, and hydrates island
 * components in the DOM. The runtime manages the full lifecycle:
 * 1. `scan()` — find island elements via a CSS selector
 * 2. schedule — defer hydration according to each island's activation
 *    strategy
 * 3. hydrate — ask the configured `resolve` function for the island module,
 *    call `init()`, and store the cleanup
 * 4. `destroy()` — tear down active islands, cancel schedules, and invalidate
 *    pending hydrations
 *
 * @remarks
 * Cleanup handles are generation-scoped. If an island is disposed and
 * re-scheduled while its module is resolving, token guards prevent the stale
 * module from initialising. Returned `init()` cleanups run without dependency
 * tracking or an active owner, including when disposal is triggered from
 * reactive code. `hydrate()` records its generation before `getName` or
 * `resolve` runs on the next microtask, so synchronous same-element re-entry
 * shares that generation and immediate disposal can cancel before resolution.
 *
 * A generation started by `scan()` is also placement-guarded: before the module
 * is requested, and again after each user callback that could invalidate it
 * (`getName`, then `getProps` immediately before `init`). Hydration is
 * cancelled silently once the host is disconnected — by a parent island's
 * `mount()`, a swapped route, or a plain `remove()`. Containment in the
 * scanning root only substitutes for being connected when that root is an
 * ordinary `DocumentFragment`, which keeps a scanned fragment hydratable before
 * it is inserted without also excusing a route root that was removed after it
 * was scanned. A `ShadowRoot` does not qualify, and neither does a detached
 * plain element: insert it first, or `hydrate()` its islands directly.
 *
 * Cancellation is silent, but failures are not. Anything a callback has already
 * thrown or rejected still reaches `onError` — a rejected `resolve()`, a
 * throwing `getName` / `getProps` / `init`. Only checks the runtime performs
 * itself are skipped once the host is gone, so a host removed during an
 * otherwise successful resolution is cancelled *before* module-shape
 * validation and never reports an unsupported-module error.
 *
 * A generation started by direct `hydrate(element)` skips placement checking
 * entirely, so an element may be built off-DOM, hydrated, and inserted
 * afterwards. That is a property of the generation, not of the call: a
 * `hydrate()` that joins a live generation already started by `scan()` inherits
 * that generation's placement rule.
 *
 * @param options - Runtime configuration; only `resolve` is required.
 * @returns The runtime handle: `scan`, `hydrate`, and `destroy`.
 *
 * @example
 * ```ts
 * const runtime = createIslandRuntime({
 *   resolve: (name) => {
 *     // data-island is markup-controlled input — constrain it before it
 *     // becomes an import specifier (or use an explicit allowlist map).
 *     if (!/^[a-z0-9-]+$/.test(name)) {
 *       throw new Error(`Invalid island name: ${name}`);
 *     }
 *     return import(`/islands/${name}.js`);
 *   },
 * });
 *
 * runtime.scan();
 * ```
 */
export function createIslandRuntime<Props = unknown>(
  options: IslandRuntimeOptions<Props>,
): IslandRuntime {
  interface HydrationTask {
    promise: Promise<void>;
    token: number;
  }

  const selector = options.selector ?? '[data-island]';
  const hydrated = new Set<Element>(); // Elements that have been fully initialised
  const active = new Map<Element, Cleanup>(); // Cleanup functions for hydrated islands
  const pending = new Map<Element, HydrationTask>(); // Latest in-flight hydration per element
  const scheduled = new Map<Element, Cleanup>(); // Cancellation functions for deferred activations
  const tokens = new Map<Element, number>(); // Monotonic tokens to detect stale operations
  let nextToken = 0;

  // Resolve island name from element — defaults to the data-island attribute.
  const getName =
    options.getName ??
    ((element: Element) => {
      return element.getAttribute('data-island');
    });

  // Parse island props from JSON in the data-props attribute.
  const getProps: (element: Element) => Props =
    options.getProps ??
    ((element: Element) => {
      return parseJsonAttribute(element, 'data-props', {} as Props);
    });

  // Determine the activation strategy from data-client. A missing attribute
  // keeps the documented 'load' default; a present-but-empty or unknown value
  // (matched exactly, no trimming) throws so schedule() fails closed: the
  // error routes through onError and the island stays inactive.
  const getStrategy =
    options.getStrategy ??
    ((element: Element) => {
      const strategy = element.getAttribute('data-client');

      if (strategy === null) {
        return 'load';
      }

      return requireActivationStrategy(strategy);
    });

  // Read the media query string (for strategy='media') from data-media.
  const getMediaQuery =
    options.getMediaQuery ??
    ((element: Element) => {
      return element.getAttribute('data-media');
    });

  // Reports a background hydration failure. Only scheduled scan()
  // paths route here — direct hydrate() rejects to its caller instead.
  // Defaults to console.error when no handler is supplied.
  const onError =
    options.onError ??
    ((error: unknown) => {
      console.error(error);
    });

  // Resolves the island name defensively for error reporting. getName may
  // itself be the source of the failure, so a throw here degrades to null
  // rather than masking the original error.
  function reportError(error: unknown, element: Element): void {
    let name: string | null = null;

    try {
      name = getName(element) || null;
    } catch {
      name = null;
    }

    onError(error, element, name);
  }

  // Invalidates one island generation, cancels its schedule, and runs its active
  // cleanup. In-flight module resolution stays tracked until it settles. Other
  // bookkeeping is cleared before teardown so a throwing cleanup cannot leave
  // the generation half-tracked.
  function disposeElement(element: Element, token?: number): void {
    if (token !== undefined && tokens.get(element) !== token) {
      return;
    }

    tokens.delete(element);

    const cancelScheduled = scheduled.get(element);
    scheduled.delete(element);

    const cleanup = active.get(element);
    active.delete(element);

    hydrated.delete(element);

    runAll([cancelScheduled, cleanup]);
  }

  // A scan handle must be able to dispose a live generation without becoming
  // the reason its element stays alive after that generation ends. Runtime
  // maps keep live generations strong; the handle itself keeps only a WeakRef.
  function generationCleanup(element: Element, token?: number): Cleanup {
    const elementRef = new WeakRef(element);
    let dispose: typeof disposeElement | undefined = disposeElement;

    return () => {
      const run = dispose;
      dispose = undefined;

      const current = elementRef.deref();

      if (run && current) {
        run(current, token);
      }
    };
  }

  // Hydrates a single island element: resolves its module, extracts the init
  // function, calls it with the element and parsed props, and stores the
  // cleanup. Token guards discard stale module resolutions; placement guards
  // discard hosts that left the DOM while the module was in flight.
  async function hydrate(
    element: Element,
    token?: number,
    placement?: ScanPlacement,
  ): Promise<void> {
    if (token !== undefined && tokens.get(element) !== token) {
      return;
    }

    if (hydrated.has(element)) {
      return;
    }

    const existing = pending.get(element);

    if (existing && existing.token === tokens.get(element)) {
      return existing.promise;
    }

    const currentToken = token ?? nextToken++;
    tokens.set(element, currentToken);

    // Clear the scheduled entry before cancelling it, matching disposeElement's
    // clear-first policy so a throwing cancel cannot leave a stale entry.
    const cancelScheduled = scheduled.get(element);
    scheduled.delete(element);
    cancelScheduled?.();

    const run = async (): Promise<void> => {
      if (tokens.get(element) !== currentToken) {
        return;
      }

      // Before loading: skip the module request entirely for a host that is
      // already gone. Cancellation is silent — a removed island is an ordinary
      // outcome of a route swap or a list rerender, not a failure to report.
      if (!isStillPlaced(element, placement)) {
        return;
      }

      const name = getName(element);

      // getName() is user code: it can remove the host or dispose this
      // generation. Recheck ahead of the missing-name validation, so a host
      // that getName() itself removed is cancelled silently rather than
      // reported for a name nobody is waiting on.
      if (
        tokens.get(element) !== currentToken ||
        !isStillPlaced(element, placement)
      ) {
        return;
      }

      if (!name) {
        throw new Error('Island element is missing a non-empty name.');
      }

      const moduleValue = await options.resolve(name, element);

      if (tokens.get(element) !== currentToken) {
        return;
      }

      // After loading: the host may have been removed while the module was in
      // flight. Checked ahead of the module-shape validation so a removed
      // island reports nothing at all, rather than a TypeError about a module
      // whose init() was never going to run.
      if (!isStillPlaced(element, placement)) {
        return;
      }

      const init = normalizeIslandInit(moduleValue);

      if (!init) {
        throw new TypeError(
          `Island module ${JSON.stringify(name)} does not export a supported init function.`,
        );
      }

      const props = getProps(element);

      // getProps() is the last user callback before init(), and it can remove
      // the host or call destroy(). Read it into a local, then recheck both
      // guards, so init() cannot run against a generation or a placement that
      // its own props reader invalidated.
      if (
        tokens.get(element) !== currentToken ||
        !isStillPlaced(element, placement)
      ) {
        return;
      }

      const maybeCleanup: unknown = init(element, props);

      // TypeScript rejects PromiseLike-returning init functions. If plain
      // JavaScript still supplies one, observe an eventual rejection before
      // reporting the synchronous contract violation.
      // Duck typing keeps this correct for cross-realm promises and callable
      // thenables as well as native promises from this window.
      if (observePromiseLikeResult(maybeCleanup)) {
        throw new TypeError(
          `Island ${JSON.stringify(name)} init() must be synchronous and must not return a PromiseLike value.`,
        );
      }

      if (maybeCleanup != null && typeof maybeCleanup !== 'function') {
        throw new TypeError(
          `Island ${JSON.stringify(name)} init() must return a cleanup function, null, or undefined.`,
        );
      }

      const cleanup =
        maybeCleanup == null
          ? noop
          : neutralCleanupFor(maybeCleanup as Cleanup);

      if (tokens.get(element) !== currentToken) {
        // init() disposed or re-scheduled its own generation. Dispose the stale
        // result. A throw propagates with the rest of the task: scheduled paths
        // route it to onError; direct hydrate() rejects to its caller.
        cleanup();

        return;
      }

      hydrated.add(element);
      active.set(element, cleanup);
    };

    // Publish the task before any user callback can run. getName() and
    // resolve() may synchronously re-enter hydrate() or scan(); starting run()
    // in the next microtask lets those calls observe and reuse this generation
    // instead of creating a replacement with conflicting bookkeeping.
    const task = Promise.resolve()
      .then(run)
      .finally(() => {
        if (pending.get(element)?.promise === task) {
          pending.delete(element);
        }

        // Reclaim the token when this attempt neither hydrated the element nor was
        // superseded by a newer one. Otherwise a failed or no-op hydration
        // (rejected resolve/init, or a missing name/init) leaves the element in
        // `tokens` until destroy() or an explicit scan/schedule cleanup — a slow
        // retention of detached elements for a long-lived runtime that scans
        // failing fragments. The currentToken guard preserves a re-scheduled newer
        // token; the hydrated guard preserves the token for a live island, which
        // disposeElement clears on teardown.
        if (!hydrated.has(element) && tokens.get(element) === currentToken) {
          tokens.delete(element);
        }
      });

    pending.set(element, { promise: task, token: currentToken });

    return task;
  }

  // Schedules an island for deferred hydration according to its activation
  // strategy. The returned cleanup only controls the generation observed or
  // created by this call. `root` is the subtree scan() found the element in;
  // it travels with the deferred activation so hydration can tell a host that
  // is still placed from one that has since been removed.
  function schedule(element: Element, placement?: ScanPlacement): Cleanup {
    if (hydrated.has(element)) {
      const token = tokens.get(element);

      return generationCleanup(element, token);
    }

    const existingToken = tokens.get(element);
    const existingPending = pending.get(element);

    if (
      existingToken !== undefined &&
      (scheduled.has(element) || existingPending?.token === existingToken)
    ) {
      return generationCleanup(element, existingToken);
    }

    const token = nextToken++;
    tokens.set(element, token);

    let cleanup: Cleanup;

    try {
      // getStrategy / getMediaQuery may throw — treated as a background failure
      // for this island, not a configuration error of the scan. The media
      // query is only read for 'media' islands, so a throwing getMediaQuery
      // never affects islands that do not use it.
      const strategy = requireActivationStrategy(getStrategy(element));
      const mediaQuery = strategy === 'media' ? getMediaQuery(element) : null;

      cleanup = scheduleHydration({
        element,
        idleTimeout: options.idleTimeout,
        load: () => {
          // Scheduled background hydration: route any failure to onError
          // instead of leaving an unhandled rejection.
          void hydrate(element, token, placement).catch((error) => {
            reportError(error, element);
          });
        },
        mediaQuery,
        strategy,
        visibleRootMargin: options.visibleRootMargin,
      });
    } catch (error) {
      // A user strategy callback may have re-entered schedule() and installed a
      // replacement generation before throwing. Only clear the generation this
      // call still owns.
      if (tokens.get(element) === token) {
        tokens.delete(element);
      }

      reportError(error, element);

      return noop;
    }

    // getStrategy(), getMediaQuery(), or platform scheduling may synchronously
    // re-enter or dispose this element. Do not overwrite a newer generation's
    // cancellation handle; cancel only the stale schedule created by this call.
    if (tokens.get(element) !== token) {
      cleanup();

      return noop;
    }

    scheduled.set(element, cleanup);

    return generationCleanup(element, token);
  }

  // Scheduling is kept out of scan()'s scope deliberately. `root` must not be
  // referenced by any closure created inside scan(): V8 context-allocates only
  // captured variables, so a closure over `root` there would be a sibling of
  // the returned disposeScan handle and share its context — and a retained
  // handle would then pin the whole scanned subtree, including every element
  // it discovered. The loop body below is not a closure, so `root` stays
  // stack-allocated. Same discipline as the module-scope factories in
  // src/core/root.ts.
  function scheduleIslands(root: ParentNode): Cleanup[] {
    const cleanups: Cleanup[] = [];

    // Purely a property of the root's type, so it is computed once here rather
    // than re-derived per element on every check.
    const placement: ScanPlacement = {
      allowDetached: isPlainDocumentFragment(root),
      root,
    };

    for (const element of collectIslands(root, selector)) {
      cleanups.push(schedule(element, placement));
    }

    return cleanups;
  }

  // Scans a DOM subtree for island elements and schedules each one.
  // Returns a cleanup that disposes all discovered islands.
  function scan(root: ParentNode = document): Cleanup {
    let cleanups = scheduleIslands(root);
    let disposed = false;

    const disposeScan = (): void => {
      if (disposed) {
        return;
      }

      disposed = true;

      // Clear captured element cleanups before running user teardown. A
      // retained handle therefore cannot pin its discovered subtree, even if
      // one island cleanup throws.
      const pendingCleanups = cleanups;
      cleanups = [];

      // Dispose every discovered island best-effort so one throwing island
      // cleanup does not strand the rest; the first error still bubbles.
      runAll(pendingCleanups);
    };

    return disposeScan;
  }

  // Tears down every current island generation and invalidates pending work.
  // Every island is disposed best-effort so a throwing cleanup cannot prevent
  // the others from being torn down; the first error is rethrown afterwards.
  function destroy(): void {
    const elements = [
      ...new Set([...scheduled.keys(), ...active.keys(), ...tokens.keys()]),
    ];

    runAll(elements.map((element) => () => disposeElement(element)));
  }

  // Only the element is public. Returning the internal implementation directly
  // would expose its token and placement parameters to JavaScript callers,
  // where a stray second argument fails the token guard and silently skips
  // hydration instead of starting one.
  return {
    destroy,
    hydrate: (element: Element) => hydrate(element),
    scan,
  };
}
