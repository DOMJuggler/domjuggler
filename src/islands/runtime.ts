import type { Cleanup } from '../core/types.js';
import { noop } from '../internal/utils.js';
import { parseJsonAttribute } from './props.js';
import { collectIslands } from './scan.js';
import { scheduleHydration } from './strategies.js';
import type {
  IslandActivationStrategy,
  IslandInit,
  IslandModuleLike,
  IslandRuntime,
  IslandRuntimeOptions,
} from './types.js';

// Extracts the `init` function from a flexible module shape.
// Supports: { init }, { default: init }, and { default: { init } }.
// Returns null if no valid init function is found.
function normalizeIslandInit<Props>(
  moduleValue: IslandModuleLike<Props>,
): IslandInit<Props> | null {
  if ('init' in moduleValue && typeof moduleValue.init === 'function') {
    return moduleValue.init;
  }

  if ('default' in moduleValue) {
    const defaultValue = moduleValue.default;

    if (typeof defaultValue === 'function') {
      return defaultValue;
    }

    if (
      defaultValue &&
      typeof defaultValue === 'object' &&
      'init' in defaultValue &&
      typeof defaultValue.init === 'function'
    ) {
      return defaultValue.init;
    }
  }

  return null;
}

/**
 * Creates an island runtime that discovers, schedules, and hydrates island
 * components in the DOM. The runtime manages the full lifecycle:
 * 1. `scan()` / `start()` — find island elements via a CSS selector
 * 2. schedule — defer hydration according to each island's activation
 *    strategy
 * 3. hydrate — dynamically import the island module, call `init()`, store
 *    the cleanup
 * 4. `destroy()` — tear down all active islands and cancel pending hydrations
 *
 * @remarks
 * Stale async operations are guarded: if an island is disposed and
 * re-scheduled while its module is still loading, the old load is silently
 * discarded.
 *
 * @param options - Runtime configuration; only `resolve` is required.
 * @returns The runtime handle: `start`, `scan`, `hydrate`, and `destroy`.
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
 * runtime.start();
 * ```
 */
export function createIslandRuntime<Props = Record<string, unknown>>(
  options: IslandRuntimeOptions<Props>,
): IslandRuntime {
  const selector = options.selector ?? '[data-island]';
  const hydrated = new Set<Element>(); // Elements that have been fully initialised
  const active = new Map<Element, Cleanup>(); // Cleanup functions for hydrated islands
  const pending = new Map<Element, Promise<void>>(); // In-flight hydration promises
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
  const getProps =
    options.getProps ??
    ((element: Element) => {
      return parseJsonAttribute(element, 'data-props', {} as Props);
    });

  // Determine the activation strategy — defaults to data-client attribute, falling back to 'load'.
  const getStrategy =
    options.getStrategy ??
    ((element: Element) => {
      const strategy = element.getAttribute('data-client');
      return (strategy as IslandActivationStrategy | null) ?? 'load';
    });

  // Read the media query string (for strategy='media') from data-media.
  const getMediaQuery =
    options.getMediaQuery ??
    ((element: Element) => {
      return element.getAttribute('data-media');
    });

  // Reports a background hydration failure. Only scheduled start()/scan()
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
      name = getName(element);
    } catch {
      name = null;
    }

    onError(error, element, name);
  }

  // Runs every teardown best-effort: a throwing one does not prevent the
  // others from running. The first error (if any) is rethrown once all have
  // been attempted, so callers still observe the failure. Falsy entries are
  // skipped for convenience.
  function runAll(teardowns: Array<Cleanup | undefined>): void {
    const errors: unknown[] = [];

    for (const teardown of teardowns) {
      if (!teardown) {
        continue;
      }

      try {
        teardown();
      } catch (error) {
        errors.push(error);
      }
    }

    if (errors.length > 0) {
      throw errors[0];
    }
  }

  // Fully tears down an island: cancels any pending schedule and runs the
  // active cleanup. Bookkeeping is cleared up front so that a throwing cleanup
  // cannot leave the element half-tracked; the teardowns then run best-effort
  // and the first error is rethrown.
  function disposeElement(element: Element): void {
    tokens.delete(element);
    pending.delete(element);

    const cancelScheduled = scheduled.get(element);
    scheduled.delete(element);

    const cleanup = active.get(element);
    active.delete(element);

    hydrated.delete(element);

    runAll([cancelScheduled, cleanup]);
  }

  // Hydrates a single island element: resolves its module, extracts the init
  // function, calls it with the element and parsed props, and stores the
  // cleanup. Token guards ensure that if the element is disposed during the
  // async module load, the result is discarded.
  async function hydrate(element: Element, token?: number): Promise<void> {
    if (hydrated.has(element)) {
      return;
    }

    const existing = pending.get(element);

    if (existing) {
      return existing;
    }

    const currentToken = token ?? nextToken++;
    tokens.set(element, currentToken);

    // Clear the scheduled entry before cancelling it, matching disposeElement's
    // clear-first policy so a throwing cancel cannot leave a stale entry.
    const cancelScheduled = scheduled.get(element);
    scheduled.delete(element);
    cancelScheduled?.();

    const task = (async () => {
      const name = getName(element);

      if (!name) {
        return;
      }

      const moduleValue = await options.resolve(name, element);

      if (tokens.get(element) !== currentToken) {
        return;
      }

      const init = normalizeIslandInit(moduleValue);

      if (!init) {
        return;
      }

      const maybeCleanup = await init(element, getProps(element));
      const cleanup = maybeCleanup ?? noop;

      if (tokens.get(element) !== currentToken) {
        // The island was disposed or re-scheduled mid-load. Dispose the now
        // stale result. A throw propagates with the rest of the task: on
        // scheduled paths the load wrapper's catch routes it to onError; for a
        // direct hydrate() it rejects to the caller, who owns that call.
        cleanup();

        return;
      }

      hydrated.add(element);
      active.set(element, cleanup);
    })().finally(() => {
      if (pending.get(element) === task) {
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

    pending.set(element, task);

    return task;
  }

  // Schedules an island for deferred hydration according to its activation
  // strategy. Returns a cleanup that cancels the schedule and disposes the
  // island if it was already hydrated.
  function schedule(element: Element): Cleanup {
    if (hydrated.has(element)) {
      return () => {
        disposeElement(element);
      };
    }

    if (scheduled.has(element) || pending.has(element)) {
      return () => {
        disposeElement(element);
      };
    }

    const token = nextToken++;
    tokens.set(element, token);

    let cleanup: Cleanup;

    try {
      // getStrategy / getMediaQuery may throw — treated as a background failure
      // for this island, not a configuration error of the scan. The media
      // query is only read for 'media' islands, so a throwing getMediaQuery
      // never affects islands that do not use it.
      const strategy = getStrategy(element);
      const mediaQuery = strategy === 'media' ? getMediaQuery(element) : null;

      cleanup = scheduleHydration({
        element,
        load: () => {
          // Scheduled background hydration: route any failure to onError
          // instead of leaving an unhandled rejection.
          void hydrate(element, token).catch((error) => {
            reportError(error, element);
          });
        },
        mediaQuery,
        strategy,
      });
    } catch (error) {
      tokens.delete(element);
      reportError(error, element);

      return noop;
    }

    scheduled.set(element, cleanup);

    return () => {
      disposeElement(element);
    };
  }

  // Scans a DOM subtree for island elements and schedules each one.
  // Returns a cleanup that disposes all discovered islands.
  function scan(root: ParentNode = document): Cleanup {
    const cleanups = collectIslands(root, selector).map((element) =>
      schedule(element),
    );

    return () => {
      // Dispose every discovered island best-effort so one throwing island
      // cleanup does not strand the rest; the first error still bubbles.
      runAll(cleanups);
    };
  }

  // Convenience entry point — an alias for scan(). Finds and activates all
  // islands under the given root (defaults to document).
  function start(root: ParentNode = document): Cleanup {
    return scan(root);
  }

  // Tears down every tracked island — scheduled, active, or pending. Every
  // island is disposed best-effort so a throwing cleanup cannot prevent the
  // others from being torn down; the first error is rethrown afterwards.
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
    start,
  };
}
