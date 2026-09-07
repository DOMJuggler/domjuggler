# Changelog

All notable changes to domjuggler are recorded here. This file follows the
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) structure and uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). It is maintained
manually.

domjuggler has not been published yet. Until 0.1.0 ships there is one section,
below, and it describes the release as it will ship rather than the path taken
to get there: further user-visible changes are folded into it — condensing the
existing wording — instead of accumulating under a separate `Unreleased`
heading or bumping the version. Entry-by-entry flow starts once 0.1.0 is on
npm.

## [0.1.0] - Unreleased

Initial release.

### Added

- Reactive core: `signal()` with `Object.is` write equality, lazy cached
  `memo()`, `effect()` with automatic reruns and per-run cleanup, `batch()`,
  `untrack()`, `onCleanup()`, and `root()` as a disposable ownership boundary.
  Effects and roots are synchronous by contract; a Promise-returning callback
  is rejected rather than silently losing tracking and cleanup ownership.
- DOM bindings that accept either a static value or an accessor and return a
  cleanup: `text()`, `attr()`, `prop()`, `classList()`, and `style()`.
- `on()` for event listeners, registering removal with the current owner scope.
- `enhance()` for behavior over existing server-rendered HTML, and `mount()`
  for containers the client runtime owns (children are cleared before setup).
- Anchored regions between paired comment anchors: `when()` for conditionals
  and keyed `each()` for lists, each with one owner scope per branch or row.
  `each()` passes live item and index accessors to `render` and uses native
  `moveBefore()` where available, so reordering preserves focus and media
  state; `insertBefore()` remains the fallback.
- Islands runtime via `createIslandRuntime()`: `scan()`, `hydrate()`,
  `dispose()`, and `destroy()`, with `load` / `idle` / `visible` / `media`
  activation strategies, `idleTimeout` and `visibleRootMargin` options, an
  `onError` channel for scheduled background failures, and placement guards that
  cancel scan-started hydration for a host that left the DOM. Direct `hydrate()`
  is caller-owned and skips that check, so an element can be built off-DOM,
  hydrated, and inserted afterwards. `dispose(element)` is an element-scoped
  `destroy()`, and the only targeted release for an island the runtime's
  selector excludes.
- Four API entry points — `domjuggler`, `domjuggler/core`, `domjuggler/dom`,
  and `domjuggler/islands` — plus a `domjuggler/standalone` subpath: the same
  public surface built as one self-contained, import-free file for no-bundler
  use.
- TypeScript definitions for the whole public surface, shipped with the
  package. Every callback that may opt out of a return — `enhance()`/`mount()`
  setup, island `init()`, and the `when()`/`each()` builders — accepts a
  separately declared function with no `return`. Admitting that shape means a
  `void`-annotated async function type-checks, so each of them also rejects a
  PromiseLike result at runtime, observing its rejection rather than letting it
  escape unhandled.

[0.1.0]: https://github.com/domjuggler/domjuggler/releases/tag/v0.1.0
