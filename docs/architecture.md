# Architecture

`domjuggler` is split into three public layers:

- `core` for reactive primitives
- `dom` for DOM-first enhancement utilities
- `islands` for host-agnostic island bootstrapping

The main architectural rule is that `core` knows nothing about the DOM, and `islands` stays generic enough for any static-site host to adopt.

Current architectural decisions:

- `core` uses a synchronous push-pull graph with lazy cached memos and outer-batch flushing
- `dom` will preserve existing HTML by default and use anchored DOM updates for `when` and keyed `each`
- `enhance()` creates a disposable root scope for cleanup ownership
- `mount()` is reserved for DOM the client runtime owns, even though the early implementation still shares `enhance()` internals
- `islands` only exposes the runtime and public types; prop parsing, scanning, and scheduling stay internal
- the root package surface is curated explicitly rather than flattened through `export *`
- code style, import ordering, and formatting are handled through Biome instead of split ESLint/Prettier setup

Current gaps:

- DOM bindings are still mostly one-shot writes
- `mount()` still shares `enhance()` internals instead of owning and clearing a container
- `when()` and `each()` are not anchored DOM operators yet
- islands error handling still needs a dedicated policy beyond basic lifecycle guards and smoke tests
