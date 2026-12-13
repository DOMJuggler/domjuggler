import type { Cleanup } from '../core/types.js';
import { runAll } from '../internal/error-sink.js';
import { runInNeutralContext } from '../internal/execution-context.js';
import { isPlainDocumentFragment } from '../internal/fragment.js';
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

// Builds a scan() handle at module scope, so it shares no closure context with
// the runtime: once called it holds an empty list, and a retained handle keeps
// neither the scanned subtree nor the runtime's options (`resolve` and whatever
// it captures) reachable. The list is swapped out before user teardown runs, so
// a second or reentrant call finds it empty, even if one island cleanup throws.
// Every island is disposed best-effort; the first error still bubbles.
function scanDisposerFor(cleanups: Cleanup[]): Cleanup {
  return () => {
    const pendingCleanups = cleanups;
    cleanups = [];
    runAll(pendingCleanups);
  };
}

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

// The placement rule for one scanned generation. `root` is the subtree scan()
// found the element in. Containment alone cannot be the test: a removed subtree
// still contains its descendants, so a route root connected at scan time and
// since removed would keep hydrating its islands off-DOM.
//
// `allowDetached` narrows the exception to the one case that closes itself — an
// ordinary DocumentFragment, which is never connected and contains nothing once
// inserted, so the connected test takes over unaided. Detached plain elements
// and shadow roots are not covered: insert first, or hydrate() directly.
interface ScanPlacement {
  allowDetached: boolean;
  root: ParentNode;
}

// A scheduled host can leave the DOM before its module resolves — a parent
// island's mount(), a route swap, a plain remove() — so hydration is cancelled
// unless the element is still placed.
//
// Connected is the general test: it also covers an island moved elsewhere in
// the page, and one inside an attached shadow root that document.contains()
// would miss. Containment in the scanning root is accepted only for an ordinary
// DocumentFragment (see isPlainDocumentFragment), which keeps a scanned
// fragment hydratable before insertion. `isConnected` is read through
// Node.prototype: on a form host, a control named `isConnected` shadows the
// property and would keep a removed host placed.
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
    (Reflect.get(Node.prototype, 'isConnected', element) as boolean) ||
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
 * components: `scan()` finds elements by CSS selector, each one's activation
 * strategy decides when to hydrate, hydration asks `resolve` for the module and
 * calls `init()`, `dispose(element)` releases one element's generation, and
 * `destroy()` tears down active islands, cancels schedules, and invalidates
 * pending hydrations.
 *
 * @remarks
 * Cleanup handles are generation-scoped: if an island is disposed and
 * re-scheduled while its module resolves, token guards stop the stale module
 * from initialising. `init()` cleanups run without tracking or an active owner,
 * including when reactive code triggers the disposal. `hydrate()` records its
 * generation before `getName` or `resolve` runs on the next microtask, so
 * synchronous same-element re-entry shares it and immediate disposal can cancel
 * before resolution.
 *
 * Generations started by `scan()` are placement-guarded — checked before the
 * module is requested and again after `getName` and `getProps`. Once the host
 * is disconnected (a parent island's `mount()`, a swapped route, a plain
 * `remove()`) hydration is cancelled silently. Containment in the scanning root
 * substitutes for being connected only when that root is an ordinary
 * `DocumentFragment`, which keeps a scanned fragment hydratable before
 * insertion without also excusing a route root removed after it was scanned. A
 * `ShadowRoot` does not qualify, nor does a detached plain element: insert it
 * first, or `hydrate()` its islands directly.
 *
 * Cancellation is silent; failures are not. Anything a callback already threw
 * or rejected still reaches `onError`. Only the runtime's own checks are
 * skipped once the host is gone, so a host removed mid-resolution is cancelled
 * *before* module-shape validation and never reports an unsupported module.
 *
 * Direct `hydrate(element)` skips placement checking entirely, so an element may
 * be built off-DOM, hydrated, then inserted. That is a property of the
 * generation, not the call: a `hydrate()` joining a live `scan()` generation
 * inherits that generation's placement rule.
 *
 * `dispose(element)` is the element-scoped counterpart to `destroy()` rather
 * than a handle: it releases whatever generation that element currently has,
 * whichever call started it, so a `scan()` handle covering the same element
 * finds its token gone and no-ops afterwards. It is the only *targeted* release
 * for an island the selector excludes — one hydrated directly and never
 * discovered by a scan. `destroy()` reaches such an island too, but only by
 * tearing down every other island with it.
 *
 * @param options - Runtime configuration; only `resolve` is required.
 * @returns The runtime handle: `scan`, `hydrate`, `dispose`, and `destroy`.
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
 *     // Relative static part so Vite can split each island, with the island
 *     // files' extension (`.ts` for TypeScript islands); an absolute
 *     // `/islands/…` path is the static-host form.
 *     return import(`./islands/${name}.js`);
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

  // A deferred activation: how to cancel it, and the placement rule its
  // generation was scanned under. The two travel together because a direct
  // `hydrate()` that activates this schedule early must inherit both — taking
  // the token without the placement rule would let a removed host hydrate.
  interface ScheduledActivation {
    cancel: Cleanup;
    placement: ScanPlacement | undefined;
  }

  const selector = options.selector ?? '[data-island]';
  const active = new Map<Element, Cleanup>(); // Cleanup functions for hydrated islands
  // Latest in-flight hydration per element. Weak, since only get, set, and
  // delete use it: a request that never settles must not keep its host alive
  // after the generation is disposed.
  const pending = new WeakMap<Element, HydrationTask>();
  const scheduled = new Map<Element, ScheduledActivation>(); // Deferred activations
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

  // Reports a background hydration failure. Scan-owned generations route here,
  // including when hydrate() activates one early or joins its pending
  // hydration; the caller's promise rejects too. A generation hydrate() started
  // on its own reports only through that promise.
  // Defaults to console.error with all three arguments, so the console names
  // the failing host and island, not just the error. The wrapper reads
  // console.error at call time, so a console patched later still receives it.
  const onError =
    options.onError ??
    ((error: unknown, element: Element, name: string | null) => {
      console.error(error, element, name);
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
  // cleanup. In-flight module resolution stays tracked until it settles, but
  // only weakly (see `pending`). Other bookkeeping is cleared before teardown
  // so a throwing cleanup cannot leave the generation half-tracked.
  function disposeElement(element: Element, token?: number): void {
    if (token !== undefined && tokens.get(element) !== token) {
      return;
    }

    tokens.delete(element);

    const cancelScheduled = scheduled.get(element)?.cancel;
    scheduled.delete(element);

    const cleanup = active.get(element);
    active.delete(element);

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

    if (active.has(element)) {
      return;
    }

    const existing = pending.get(element);

    if (existing && existing.token === tokens.get(element)) {
      return existing.promise;
    }

    // A direct `hydrate()` (no token) activates a deferred generation in place
    // rather than replacing it: it adopts the scheduled token so the `scan()`
    // handle that created it keeps ownership, and the scheduled placement rule
    // so a host removed mid-resolution is still cancelled. Minting a fresh
    // token here would orphan the scan handle, whose cleanup would then no-op
    // forever and leave the island's own cleanup unreachable.
    const adopted = token === undefined ? scheduled.get(element) : undefined;
    const adoptedToken = adopted && tokens.get(element);
    const currentToken = adoptedToken ?? token ?? nextToken++;
    const currentPlacement = adopted ? adopted.placement : placement;

    tokens.set(element, currentToken);

    // Clear the scheduled entry before cancelling it, matching disposeElement's
    // clear-first policy so a throwing cancel cannot leave a stale entry.
    const cancelScheduled = scheduled.get(element)?.cancel;
    scheduled.delete(element);
    cancelScheduled?.();

    const run = async (): Promise<void> => {
      if (tokens.get(element) !== currentToken) {
        return;
      }

      // Before loading: skip the module request entirely for a host that is
      // already gone. Cancellation is silent — a removed island is an ordinary
      // outcome of a route swap or a list rerender, not a failure to report.
      if (!isStillPlaced(element, currentPlacement)) {
        return;
      }

      const name = getName(element);

      // getName() is user code: it can remove the host or dispose this
      // generation. Recheck ahead of the missing-name validation, so a host
      // that getName() itself removed is cancelled silently rather than
      // reported for a name nobody is waiting on.
      if (
        tokens.get(element) !== currentToken ||
        !isStillPlaced(element, currentPlacement)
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
      if (!isStillPlaced(element, currentPlacement)) {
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
      // the host or call destroy() — so recheck both guards, or init() could run
      // against a generation its own props reader invalidated.
      if (
        tokens.get(element) !== currentToken ||
        !isStillPlaced(element, currentPlacement)
      ) {
        return;
      }

      const maybeCleanup: unknown = init(element, props);

      // TypeScript rejects PromiseLike-returning init functions; if plain JS
      // supplies one anyway, observe its eventual rejection before reporting the
      // contract violation. Duck typing covers cross-realm promises and callable
      // thenables, not just native ones from this window.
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

      active.set(element, cleanup);
    };

    // Publish the task before any user callback runs. getName() and resolve()
    // may synchronously re-enter hydrate() or scan(); deferring run() to the
    // next microtask lets those calls reuse this generation instead of creating
    // a replacement with conflicting bookkeeping.
    const task = Promise.resolve()
      .then(run)
      .finally(() => {
        if (pending.get(element)?.promise === task) {
          pending.delete(element);
        }

        // Reclaim the generation when this attempt neither hydrated the element
        // nor was superseded. Otherwise a failed or no-op hydration leaves it in
        // `tokens` until destroy() — a slow retention of detached elements for a
        // long-lived runtime scanning failing fragments. The currentToken guard
        // preserves a re-scheduled newer generation; the active guard preserves
        // a live island's, which disposeElement clears on teardown.
        if (!active.has(element) && tokens.get(element) === currentToken) {
          tokens.delete(element);
        }
      });

    pending.set(element, { promise: task, token: currentToken });

    // Activating a scheduled generation early cancels the `load` callback that
    // would have routed its failure to onError, but the generation is still
    // scan-owned: its origin decides background reporting, not the call that
    // happened to start it. Report on a separate branch so this fires exactly
    // once and the caller still observes the rejection on the returned promise.
    if (adopted) {
      void task.catch((error) => {
        reportError(error, element);
      });
    }

    return task;
  }

  // Schedules an island for deferred hydration per its activation strategy. The
  // returned cleanup controls only the generation this call observed or created.
  // `placement` travels with the deferred activation so hydration can tell a
  // still-placed host from one that has since been removed.
  function schedule(element: Element, placement?: ScanPlacement): Cleanup {
    const existingToken = tokens.get(element);

    if (active.has(element)) {
      return generationCleanup(element, existingToken);
    }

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

    scheduled.set(element, { cancel: cleanup, placement });

    return generationCleanup(element, token);
  }

  // scan() builds its handle with the module-scope scanDisposerFor(), never
  // inline: V8 context-allocates captured variables, so a handle created in
  // here would share a context with the closures around it, and a retained
  // handle would keep the scanned subtree and this runtime reachable. The
  // arrow below does capture `root`, but it shares that context with nothing
  // and is dropped when scheduling returns. Same discipline as disposerFor()
  // in src/internal/owner.ts.
  //
  // Scheduling runs untracked and ownerless, like every other call the runtime
  // makes into user code: a scan() inside an effect must not subscribe it to
  // reads in getStrategy, getMediaQuery, or a synchronous onError.
  function scheduleIslands(root: ParentNode): Cleanup[] {
    return runInNeutralContext(() => {
      const cleanups: Cleanup[] = [];

      // Purely a property of the root's type, so it is computed once here
      // rather than re-derived per element on every check.
      const placement: ScanPlacement = {
        allowDetached: isPlainDocumentFragment(root),
        root,
      };

      for (const element of collectIslands(root, selector)) {
        cleanups.push(schedule(element, placement));
      }

      return cleanups;
    });
  }

  // Scans a DOM subtree for island elements and schedules each one.
  // Returns a cleanup that disposes all discovered islands.
  function scan(root: ParentNode = document): Cleanup {
    return scanDisposerFor(scheduleIslands(root));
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

  // Only the element is public on either wrapper. Returning the internal
  // implementations directly would expose their token parameters (and
  // hydrate's placement) to JavaScript callers, where a stray second argument
  // fails the token guard and silently skips the work instead of doing it:
  // no hydration started, or no generation disposed.
  return {
    destroy,
    dispose: (element: Element) => {
      disposeElement(element);
    },
    hydrate: (element: Element) => hydrate(element),
    scan,
  };
}
