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

// Creates an island runtime that discovers, schedules, and hydrates island
// components in the DOM. The runtime manages the full lifecycle:
//   1. scan() / start() — find island elements via a CSS selector
//   2. schedule — defer hydration according to each island's activation strategy
//   3. hydrate — dynamically import the island module, call init(), store cleanup
//   4. destroy — tear down all active islands and cancel pending hydrations
//
// Tokens are used to guard against stale async operations: if an island is
// disposed and re-scheduled while its module is still loading, the old load
// is silently discarded because its token no longer matches.
export function createIslandRuntime<Props = Record<string, unknown>>(
  options: IslandRuntimeOptions<Props>,
): IslandRuntime {
  const selector = options.selector ?? '[data-island]';
  const hydrated = new Set<Element>();       // Elements that have been fully initialised
  const active = new Map<Element, Cleanup>(); // Cleanup functions for hydrated islands
  const pending = new Map<Element, Promise<void>>(); // In-flight hydration promises
  const scheduled = new Map<Element, Cleanup>();     // Cancellation functions for deferred activations
  const tokens = new Map<Element, number>();  // Monotonic tokens to detect stale operations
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

  // Fully tears down an island: cancels pending schedule, runs active cleanup,
  // and removes the element from all tracking maps.
  function disposeElement(element: Element): void {
    tokens.delete(element);
    pending.delete(element);

    scheduled.get(element)?.();
    scheduled.delete(element);

    active.get(element)?.();
    active.delete(element);

    hydrated.delete(element);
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

    scheduled.get(element)?.();
    scheduled.delete(element);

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
        cleanup();
        return;
      }

      hydrated.add(element);
      active.set(element, cleanup);
    })().finally(() => {
      if (pending.get(element) === task) {
        pending.delete(element);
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

    const cleanup = scheduleHydration({
      element,
      load: () => {
        void hydrate(element, token);
      },
      mediaQuery: getMediaQuery(element),
      strategy: getStrategy(element),
    });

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
      cleanups.forEach((cleanup) => {
        cleanup();
      });
    };
  }

  // Convenience entry point — an alias for scan(). Finds and activates all
  // islands under the given root (defaults to document).
  function start(root: ParentNode = document): Cleanup {
    return scan(root);
  }

  // Tears down every tracked island — scheduled, active, or pending.
  function destroy(): void {
    [
      ...new Set([...scheduled.keys(), ...active.keys(), ...tokens.keys()]),
    ].forEach((element) => {
      disposeElement(element);
    });
  }

  return {
    destroy,
    hydrate,
    scan,
    start,
  };
}
