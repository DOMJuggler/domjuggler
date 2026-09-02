import type { Cleanup } from '../core/types.js';

/**
 * When an island should be activated (hydrated):
 * - `'load'` — a queued task after `scan()` sees the island (default)
 * - `'idle'` — when the browser is idle (`requestIdleCallback`)
 * - `'visible'` — when the element enters the viewport
 *   (`IntersectionObserver`)
 * - `'media'` — when a CSS media query matches
 */
export type IslandActivationStrategy = 'load' | 'idle' | 'visible' | 'media';

/**
 * The initialisation function that an island module must export.
 * Receives the host element and parsed props, and optionally returns a
 * cleanup function to tear down the island. `null` and `undefined` both mean
 * that no cleanup is needed. Initialisation is synchronous; asynchronous work
 * should start inside `init()` and be cancelled by its cleanup.
 */
export type IslandInit<Props = unknown> = (
  element: Element,
  props: Props,
) => Cleanup | null | undefined;

/** A module that exposes an `init` function directly. */
export interface IslandModule<Props = unknown> {
  init: IslandInit<Props>;
}

/**
 * Module shape a `resolve` implementation may return — either a named `init`
 * export or a default export that is the init function.
 */
export type IslandModuleLike<Props = unknown> =
  | IslandModule<Props>
  | { default: IslandInit<Props> };

/**
 * Shared configuration for `createIslandRuntime`.
 */
interface IslandRuntimeBaseOptions<Props> {
  /**
   * Reads the media query string for `'media'` islands — defaults to the
   * `data-media` attribute.
   */
  getMediaQuery?: (element: Element) => string | null;
  /** Resolves an island's name — defaults to the `data-island` attribute. */
  getName?: (element: Element) => string | null;
  /**
   * Picks the activation strategy — defaults to the `data-client` attribute,
   * falling back to `'load'` when the attribute is absent.
   */
  getStrategy?: (element: Element) => IslandActivationStrategy;
  /**
   * Maximum wait passed to `requestIdleCallback` for `'idle'` islands.
   * Omit it to let the browser choose when idle work runs.
   */
  idleTimeout?: number;
  /**
   * Reports background hydration failures from scheduled `scan()`
   * paths: a missing or empty island name, rejected `resolve`, a resolved
   * module without a supported `init`, thrown `init`, an invalid init cleanup
   * return, malformed default `data-props`, throwing `getName` / `getProps` /
   * `getStrategy` / `getMediaQuery`, an invalid value returned by
   * `getStrategy`, a media island without a query, and cleanup that throws
   * after reentrant disposal. Receives the thrown value, host element, and
   * resolved island name when it could be determined.
   * Direct `hydrate(element)` calls are caller-owned and reject instead of
   * invoking this. Defaults to `console.error`. The handler itself must not
   * throw: depending on the failure it may run synchronously during
   * scheduling (a throwing `getStrategy` / `getMediaQuery`) or from a promise
   * continuation, and an exception from it is not caught.
   */
  onError?: (error: unknown, element: Element, name: string | null) => void;
  /**
   * Loads the module for a named island. The name comes from markup
   * (`data-island` by default), so treat it as untrusted input: validate it
   * or look it up in an explicit allowlist map before it becomes an import
   * specifier.
   */
  resolve: (name: string, element: Element) => Promise<IslandModuleLike<Props>>;
  /** CSS selector for island elements — defaults to `'[data-island]'`. */
  selector?: string;
  /**
   * `IntersectionObserver` root margin for `'visible'` islands, such as
   * `'200px'` to begin hydration shortly before an island enters the viewport.
   */
  visibleRootMargin?: string;
}

type IslandPropsReader<Props> = unknown extends Props
  ? {
      /**
       * Parses an island's props. Without this validator/reader, JSON from
       * `data-props` is passed to `init` as `unknown`.
       */
      getProps?: (element: Element) => Props;
    }
  : {
      /**
       * Validates or constructs the concrete props type passed to `init`.
       * Required whenever `Props` is narrower than `unknown`.
       */
      getProps: (element: Element) => Props;
    };

/**
 * Configuration for `createIslandRuntime`. Concrete island props require a
 * `getProps` validator/reader; otherwise default JSON props remain `unknown`.
 */
export type IslandRuntimeOptions<Props = unknown> =
  IslandRuntimeBaseOptions<Props> & IslandPropsReader<Props>;

/**
 * The public API returned by `createIslandRuntime`:
 * - `scan(root)` — find and schedule all islands under root;
 *   each cleanup handle applies only to the generations it discovered
 * - `hydrate(element)` — publish a hydration generation immediately, then
 *   begin resolving it on the next microtask. Calling it for an element whose
 *   island is already active is a no-op: it neither reinitialises the island
 *   nor registers a second cleanup
 * - `destroy()` — tear down every current island generation
 *
 * @remarks
 * Generations started by `scan()` are placement-guarded: hydration is cancelled
 * silently once the host is disconnected, so a swapped route or a parent
 * island's `mount()` cannot leave an island initialising off-DOM. Silence
 * applies to cancellation only — a rejected `resolve()` or a throwing callback
 * still reports through `onError`, while a host removed during an otherwise
 * successful resolution is cancelled before module-shape validation and reports
 * nothing. Containment in the scanning root substitutes for being connected
 * only when that root is an ordinary `DocumentFragment`, which keeps a scanned
 * fragment hydratable before insertion; a `ShadowRoot` does not qualify.
 *
 * A generation started by direct `hydrate(element)` skips that check, so an
 * element may be built off-DOM, hydrated, and inserted afterwards. A
 * `hydrate()` that joins a generation `scan()` already started inherits that
 * generation's rule.
 */
export interface IslandRuntime {
  destroy: () => void;
  hydrate: (element: Element) => Promise<void>;
  scan: (root?: ParentNode) => Cleanup;
}
