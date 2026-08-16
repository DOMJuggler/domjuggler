import type { Cleanup } from '../core/types.js';

/**
 * When an island should be activated (hydrated):
 * - `'load'` — a queued task after `start()`/`scan()` sees the island (default)
 * - `'idle'` — when the browser is idle (`requestIdleCallback`)
 * - `'visible'` — when the element enters the viewport
 *   (`IntersectionObserver`)
 * - `'media'` — when a CSS media query matches
 */
export type IslandActivationStrategy = 'load' | 'idle' | 'visible' | 'media';

/**
 * The initialisation function that an island module must export.
 * Receives the host element and parsed props, and optionally returns a
 * cleanup function (sync or async) to tear down the island. `null` and
 * `undefined` both mean that no cleanup is needed.
 */
export type IslandInit<Props = unknown> = (
  element: Element,
  props: Props,
) => Cleanup | Promise<Cleanup | null | undefined> | null | undefined;

/** A module that exposes an `init` function directly. */
export interface IslandModule<Props = unknown> {
  init: IslandInit<Props>;
}

/**
 * Flexible module shape a `resolve` implementation may return — a named
 * `init` export, a default export that is the init function, or a default
 * export object with an `init` method.
 */
export type IslandModuleLike<Props = unknown> =
  | IslandModule<Props>
  | { default: IslandInit<Props> | IslandModule<Props> }
  | { init: IslandInit<Props> };

/**
 * Configuration for `createIslandRuntime`. Only `resolve` is required —
 * everything else has sensible defaults (`data-island` selector, `data-props`
 * attribute, `data-client` strategy, etc.).
 */
export interface IslandRuntimeOptions<Props = unknown> {
  /**
   * Reads the media query string for `'media'` islands — defaults to the
   * `data-media` attribute.
   */
  getMediaQuery?: (element: Element) => string | null;
  /** Resolves an island's name — defaults to the `data-island` attribute. */
  getName?: (element: Element) => string | null;
  /**
   * Parses an island's props — defaults to JSON from the `data-props`
   * attribute.
   */
  getProps?: (element: Element) => Props;
  /**
   * Picks the activation strategy — defaults to the `data-client` attribute,
   * falling back to `'load'`.
   */
  getStrategy?: (element: Element) => IslandActivationStrategy;
  /**
   * Maximum wait passed to `requestIdleCallback` for `'idle'` islands.
   * Omit it to let the browser choose when idle work runs.
   */
  idleTimeout?: number;
  /**
   * Reports background hydration failures from scheduled `start()` / `scan()`
   * paths: a missing or empty island name, rejected `resolve`, a resolved
   * module without a supported `init`, thrown or rejected `init`, an invalid
   * init cleanup return, throwing `getName` / `getProps` / `getStrategy` /
   * `getMediaQuery`, an invalid value returned by `getStrategy`, and cleanup
   * that throws while disposing a stale async init result. Receives the thrown
   * value, host element, and resolved island name when it could be determined.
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

/**
 * The public API returned by `createIslandRuntime`:
 * - `start(root)` / `scan(root)` — find and schedule all islands under root;
 *   their cleanup handles apply only to the generations they discovered and
 *   do not keep those elements alive after explicit or runtime disposal
 * - `hydrate(element)` — immediately hydrate a single element
 * - `destroy()` — tear down every current island generation
 */
export interface IslandRuntime {
  destroy: () => void;
  hydrate: (element: Element) => Promise<void>;
  scan: (root?: ParentNode) => Cleanup;
  start: (root?: ParentNode) => Cleanup;
}
