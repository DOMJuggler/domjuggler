import type { Cleanup } from '../core/types.js';

// When an island should be activated (hydrated):
//   - 'load'    — immediately on page load (default)
//   - 'idle'    — when the browser is idle (requestIdleCallback)
//   - 'visible' — when the element enters the viewport (IntersectionObserver)
//   - 'media'   — when a CSS media query matches
export type IslandActivationStrategy = 'load' | 'idle' | 'visible' | 'media';

// The initialisation function that an island module must export.
// Receives the host element and parsed props, and optionally returns a
// cleanup function (sync or async) to tear down the island.
export type IslandInit<Props = unknown> = (
  element: Element,
  props: Props,
) => Cleanup | Promise<Cleanup | undefined> | undefined;

// A module that exposes an `init` function directly.
export interface IslandModule<Props = unknown> {
  init: IslandInit<Props>;
}

// Flexible module shape accepted by the runtime — supports named `init`
// export, default export as a function, or default export as an object
// with an `init` method.
export type IslandModuleLike<Props = unknown> =
  | IslandModule<Props>
  | { default: IslandInit<Props> | IslandModule<Props> }
  | { init: IslandInit<Props> };

// Configuration for createIslandRuntime. Only `resolve` is required —
// everything else has sensible defaults (data-island selector, data-props
// attribute, data-client strategy, etc.).
export interface IslandRuntimeOptions<Props = unknown> {
  getMediaQuery?: (element: Element) => string | null;
  getName?: (element: Element) => string | null;
  getProps?: (element: Element) => Props;
  getStrategy?: (element: Element) => IslandActivationStrategy;
  // Reports background hydration failures from scheduled `start()` / `scan()`
  // paths: rejected `resolve`, thrown or rejected `init`, throwing `getName` /
  // `getProps` / `getStrategy` / `getMediaQuery`, and cleanup that throws while
  // disposing a stale async init result. Receives the thrown value, host
  // element, and resolved island name when it could be determined. Direct
  // `hydrate(element)` calls are caller-owned and reject instead of invoking
  // this. Defaults to `console.error`. The handler itself must not throw:
  // depending on the failure it may run synchronously during scheduling (a
  // throwing `getStrategy` / `getMediaQuery`) or from a promise continuation,
  // and an exception from it is not caught.
  onError?: (error: unknown, element: Element, name: string | null) => void;
  resolve: (name: string, element: Element) => Promise<IslandModuleLike<Props>>;
  selector?: string;
}

// The public API returned by createIslandRuntime.
//   - start(root) / scan(root) — find and schedule all islands under root
//   - hydrate(element) — immediately hydrate a single element
//   - destroy() — tear down every active island
export interface IslandRuntime {
  destroy: () => void;
  hydrate: (element: Element) => Promise<void>;
  scan: (root?: ParentNode) => Cleanup;
  start: (root?: ParentNode) => Cleanup;
}
