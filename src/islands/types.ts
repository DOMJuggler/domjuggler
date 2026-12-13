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
 * cleanup function to tear down the island. Returning nothing at all — as a
 * separately declared `export function init()` with no `return` does — means
 * no cleanup is needed, and so do explicit `null` and `undefined`.
 * Initialisation is synchronous; asynchronous work should start inside
 * `init()` and be cancelled by its cleanup.
 */
export type IslandInit<Props = unknown> = (
  element: Element,
  props: Props,
  // biome-ignore lint/suspicious/noConfusingVoidType: `void` is load-bearing in this callback return. Narrowing it to `undefined` rejects a separately declared `export function init()` whose body has no `return`, which is the documented way to author a cleanup-free island.
) => Cleanup | void | null;

/** A module that exposes an `init` function directly. */
export interface IslandModule<Props = unknown> {
  init: IslandInit<Props>;
}

/**
 * Module shape a `resolve` implementation may return — either a named `init`
 * export or a default export that is the init function. A module with both
 * runs its named `init`, so an `init` beside a default export must be an init
 * function too.
 */
export type IslandModuleLike<Props = unknown> =
  | IslandModule<Props>
  | { default: IslandInit<Props>; init?: IslandInit<Props> | undefined };

// Every optional member also admits an explicit `undefined`, which the runtime
// treats as omitted, so callers compiling with `exactOptionalPropertyTypes` can
// forward optional configuration without a conditional spread.
/**
 * Shared configuration for `createIslandRuntime`.
 */
interface IslandRuntimeBaseOptions<Props> {
  /**
   * Reads the media query string for `'media'` islands — defaults to the
   * `data-media` attribute.
   */
  getMediaQuery?: ((element: Element) => string | null) | undefined;
  /** Resolves an island's name — defaults to the `data-island` attribute. */
  getName?: ((element: Element) => string | null) | undefined;
  /**
   * Picks the activation strategy — defaults to the `data-client` attribute,
   * falling back to `'load'` when the attribute is absent.
   */
  getStrategy?: ((element: Element) => IslandActivationStrategy) | undefined;
  /**
   * Maximum wait passed to `requestIdleCallback` for `'idle'` islands.
   * Omit it to let the browser choose when idle work runs. It does not apply
   * where `requestIdleCallback` is missing, as in Safari at the time of
   * writing: `'idle'` islands then activate on a one-millisecond timer.
   */
  idleTimeout?: number | undefined;
  /**
   * Reports background hydration failures from scheduled `scan()` paths — a
   * bad island name or strategy, a rejected `resolve`, an unsupported module
   * shape, malformed `data-props`, a throwing user callback or cleanup — with
   * the thrown value, host element, and island name where one was resolved.
   *
   * Reporting follows the generation's origin, not the call that started it: a
   * scan-owned generation reports here even when `hydrate()` activates it early
   * or joins its pending hydration, and the caller's promise rejects as well. A
   * generation `hydrate()` started on its own reports only through its promise.
   *
   * Defaults to `console.error`. The handler must not throw: it may run
   * synchronously during scheduling or from a promise continuation, and an
   * exception from it is not caught.
   */
  onError?:
    | ((error: unknown, element: Element, name: string | null) => void)
    | undefined;
  /**
   * Loads the module for a named island. The name comes from markup
   * (`data-island` by default), so treat it as untrusted input: validate it
   * or look it up in an explicit allowlist map before it becomes an import
   * specifier.
   */
  resolve: (name: string, element: Element) => Promise<IslandModuleLike<Props>>;
  /** CSS selector for island elements — defaults to `'[data-island]'`. */
  selector?: string | undefined;
  /**
   * `IntersectionObserver` root margin for `'visible'` islands, such as
   * `'200px'` to begin hydration shortly before an island enters the viewport.
   */
  visibleRootMargin?: string | undefined;
}

type IslandPropsReader<Props> = unknown extends Props
  ? {
      /**
       * Parses an island's props. Without this validator/reader, JSON from
       * `data-props` is passed to `init` as `unknown`.
       */
      getProps?: ((element: Element) => Props) | undefined;
    }
  : {
      // Deliberately without `| undefined`, unlike the optional members: a
      // concrete props type must come with a reader that actually runs.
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
 * - `scan(root)` — find and schedule all islands under root; each cleanup
 *   handle applies only to the generations it discovered
 * - `hydrate(element)` — publish a hydration generation immediately, then
 *   resolve it on the next microtask. A no-op for an element whose island is
 *   already active: it neither reinitialises nor registers a second cleanup
 * - `dispose(element)` — release whatever generation that one element currently
 *   has, whichever call started it, and cancel its schedule. This is an
 *   element-scoped `destroy()`, not a handle: it disposes a `scan()` generation
 *   too, after which that scan handle no-ops for this element
 * - `destroy()` — tear down every current island generation
 *
 * `scan()` generations are placement-guarded and `hydrate()` generations are
 * not; see `createIslandRuntime` for the cancellation and error semantics.
 */
export interface IslandRuntime {
  destroy: () => void;
  dispose: (element: Element) => void;
  hydrate: (element: Element) => Promise<void>;
  scan: (root?: ParentNode) => Cleanup;
}
