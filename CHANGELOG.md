# Changelog

All notable changes to domjuggler are recorded here. This file follows the
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) structure and uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). It is maintained
manually.

## [0.1.0] - Unreleased

Initial release. It includes:

- Reactive core: `signal()` with `Object.is` write equality, lazy cached
  `memo()`, `effect()` with automatic reruns, per-run cleanup, and pending
  effects flushed in creation order, `batch()`, `untrack()`, `onCleanup()`,
  and `root()` as a disposable ownership boundary.
  Effects and roots are synchronous by contract; a Promise-returning callback
  is rejected rather than silently losing tracking and cleanup ownership.
- DOM bindings that accept either a static value or an accessor and return a
  cleanup: `text()`, `attr()`, `prop()`, `classList()`, and `style()`. A
  binding whose accessor or write throws on an update skips it and recovers
  when its data does.
- `on()` for event listeners, registering removal with the current owner scope.
  Each call is its own registration, so scopes that share a handler never
  remove each other's listener.
- `enhance()` for behavior over existing server-rendered HTML, and `mount()`
  for containers the client runtime owns (children are cleared before setup).
- Anchored regions between paired comment anchors: `when()` for conditionals
  and keyed `each()` for lists, each with one owner scope per branch or row. A
  region's controlling effect runs before the bindings inside it, so a branch
  or row is disposed before its bindings can react to the state that removed
  it. `each()` passes live item and index accessors to `render` and moves only
  the rows whose relative order changed, using native `moveBefore()` where
  available so moved rows keep focus and media state; `insertBefore()` remains
  the fallback.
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
  escape unhandled. Where a value can itself be a function — a signal's value
  or a `prop()` target — the runtime calls any function it is handed, so
  function values are passed wrapped as `() => fn`, and the types reject a bare
  one that cannot also be the updater or accessor.
- A guide for AI coding agents, shipped in the package as an
  [Agent Skill](https://agentskills.io) at `skills/domjuggler/SKILL.md`: which
  entry point fits, the habits from similar libraries that compile but fail
  here, and the rules the types cannot enforce.

[0.1.0]: https://github.com/domjuggler/domjuggler/releases/tag/v0.1.0
