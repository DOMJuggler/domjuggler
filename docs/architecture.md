# Architecture

`domjuggler` is split into three public layers:

- `core` for reactive primitives
- `dom` for DOM-first enhancement utilities
- `islands` for host-agnostic island bootstrapping

The main architectural rule is that `core` knows nothing about the DOM, and `islands` stays generic enough for any static-site generator, server, or other host to adopt.

For the learning path, start with [Docs Home](./README.md).
For practical cleanup and memory-leak prevention guidance, read
[Lifecycle and Cleanup](./lifecycle-and-cleanup.md).
For implementation details, read [Technical Deep Dive](./technical-deep-dive.md).

Architectural decisions:

- `core` uses a synchronous push-pull graph with lazy cached memos and outer-batch flushing
- `dom` preserves existing HTML by default, with cleanup-returning reactive write bindings for targeted nodes
- `dom` uses paired comment anchors for `when` conditional regions and keyed `each` list regions, with one owner scope per active branch or row
- `enhance()` creates a disposable root scope for cleanup ownership
- `mount()` creates a disposable root scope for DOM the client runtime owns and clears existing children before setup
- `islands` only exposes the runtime and public types; prop parsing, scanning, and scheduling stay internal
- the root package surface is curated explicitly rather than flattened through `export *`
- code style, import ordering, and formatting are handled through Biome instead of split ESLint/Prettier setup

## Package Boundaries

Public modules:

- `domjuggler`
- `domjuggler/core`
- `domjuggler/dom`
- `domjuggler/islands`

Internal modules stay private. In particular, island scanning, prop parsing,
scheduling helpers, owner internals, and graph internals are not public API.

## Enhancement-first DOM Rule

`enhance()` never clears the root. It binds behavior to nodes that already
exist.

`mount()` is the explicit exception. It clears the root before setup because the
client runtime owns that container.

Because domjuggler renders no HTML of its own, this choice is also the SSR
boundary: `enhance()` keeps server-rendered content (and couples to its
structure), while `mount()` produces a client-only region. Neither path has a
virtual-DOM hydration-mismatch failure mode. See
[Choosing `enhance()` vs `mount()`: the SSR boundary](./dom.md#choosing-enhance-vs-mount-the-ssr-boundary).

## Testing Shape

The repo keeps separate unit and browser projects:

- unit tests cover the reactive graph and public exports
- browser tests cover DOM bindings, anchored `when()`/`each()` regions, cleanup
  ownership, mount/enhance behavior, and islands lifecycle smoke paths

`npm run check:ci` builds, lints, typechecks the library, the example sources,
and the Node-side tooling scripts (`typecheck:scripts`), runs the unit tests and
the Chromium browser tests, validates package/type exports, and verifies the
publish contents. The full Chromium + Firefox + WebKit suite runs separately via
`npm test`.

`npm run check:release` is the same gate as `check` but swaps the Chromium-only
browser run for the full three-engine matrix. It is what `prepublishOnly`
(`npm run build && npm run check:release`) runs, so every publish is built fresh
and verified on all three browsers.
