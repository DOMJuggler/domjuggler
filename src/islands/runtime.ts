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

// Extracts the `init` function from a flexible module shape.
// Supports: { init }, { default: init }, and { default: { init } }.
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

  if (defaultValue && typeof defaultValue === 'object') {
    const defaultRecord = defaultValue as { init?: unknown };

    if (typeof defaultRecord.init === 'function') {
      return defaultRecord.init as IslandInit<Props>;
    }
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
  // cleanup. Token guards discard stale module resolutions.
  async function hydrate(element: Element, token?: number): Promise<void> {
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

      const name = getName(element);

      if (!name) {
        throw new Error('Island element is missing a non-empty name.');
      }

      const moduleValue = await options.resolve(name, element);

      if (tokens.get(element) !== currentToken) {
        return;
      }

      const init = normalizeIslandInit(moduleValue);

      if (!init) {
        throw new TypeError(
          `Island module ${JSON.stringify(name)} does not export a supported init function.`,
        );
      }

      const maybeCleanup: unknown = init(element, getProps(element));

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
  // created by this call.
  function schedule(element: Element): Cleanup {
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
          void hydrate(element, token).catch((error) => {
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

  // Scans a DOM subtree for island elements and schedules each one.
  // Returns a cleanup that disposes all discovered islands.
  function scan(root: ParentNode = document): Cleanup {
    let cleanups = collectIslands(root, selector).map((element) =>
      schedule(element),
    );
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

  return {
    destroy,
    hydrate,
    scan,
  };
}
