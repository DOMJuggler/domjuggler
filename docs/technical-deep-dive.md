# domjuggler Technical Deep Dive

This is the long source-tree walkthrough for maintainers. New users should
start with [Docs Home](./README.md) and [Getting Started](./getting-started.md).

This guide is for engineers who want to understand how `domjuggler` is
structured, how the pieces fit together, and how it can be used across
progressive-enhancement, islands, and single-page-app workflows.

Read this as a "how the system is built" walkthrough, not as the first consumer
API tutorial. For practical cleanup rules and memory-leak prevention examples,
read [Lifecycle and Cleanup](./lifecycle-and-cleanup.md).

## 1. The Mental Model

`domjuggler` is split into three public layers:

- `core`: fine-grained reactive primitives
- `dom`: DOM-first enhancement helpers
- `islands`: host-agnostic client bootstrapping for interactive regions

The package is intentionally browser-first and ESM-only.

The key design rule is:

- `core` should know nothing about the DOM
- `dom` should know nothing about site generators
- `islands` should know how to discover and hydrate browser islands, but not how a specific host generated the HTML

The root public entry point in [src/index.ts](../src/index.ts) simply curates exports from those three layers. It does not add extra runtime logic.

## 2. How the Package Is Built

### Public entry points

The package exports are defined manually in [package.json](../package.json).
The `exports` map has six keys — five importable entries plus `./package.json`:

- `domjuggler`
- `domjuggler/core`
- `domjuggler/dom`
- `domjuggler/islands`
- `domjuggler/standalone` — the same public surface as `domjuggler`, built as
  one self-contained file for no-bundler use
- `./package.json` — the conventional metadata passthrough

The importable entries map to these source entry files:

- [src/index.ts](../src/index.ts)
- [src/core/index.ts](../src/core/index.ts)
- [src/dom/index.ts](../src/dom/index.ts)
- [src/islands/index.ts](../src/islands/index.ts)
- [src/index.ts](../src/index.ts) again for `standalone`, inlined by
  [tsdown.standalone.config.ts](../tsdown.standalone.config.ts)

This is an important part of the package shape. The public API is curated on
purpose, and internal helpers such as island scanning and prop parsing are kept
private.

### Build pipeline

The package has two build configurations:

- [tsdown.config.ts](../tsdown.config.ts) builds the code-split ESM entry points
  for bundlers
- [tsdown.standalone.config.ts](../tsdown.standalone.config.ts) builds the
  import-free `dist/standalone/domjuggler.js` artifact for direct browser use

Together they:

- build multiple ESM entry points
- target browsers, not Node
- output to `dist/`
- emit readable split JavaScript plus declaration files, without source maps
- keep the standalone browser file minified and import-free
- keep the standalone artifact on the same public surface as the root
  `domjuggler` entry rather than introducing a separate API layer

The result is a small package shape that works well across the spectrum: progressively-enhanced pages, islands, multi-entry browser projects, and JavaScript-owned single-page apps.

### Validation and tests

Validation is spread across a few places:

- [vitest.config.ts](../vitest.config.ts) defines separate `unit` and `browser` projects
- [tests/unit/exports.test.ts](../tests/unit/exports.test.ts) validates the public surface and cleanup scope basics
- [tests/unit/core-reactivity.test.ts](../tests/unit/core-reactivity.test.ts) validates initial core graph behavior
- [tests/browser/smoke.browser.test.ts](../tests/browser/smoke.browser.test.ts) validates browser DOM access and parts of the islands lifecycle
- [tests/browser/islands.browser.test.ts](../tests/browser/islands.browser.test.ts) validates the islands `onError` policy, all four activation strategies, and retry/disposal robustness
- [scripts/check-examples.mjs](../scripts/check-examples.mjs) browser-smokes built examples under the Trusted Types CSP, including a path-prefix deployment pass
- [tests/unit/cleanup-handle-retention.test.ts](../tests/unit/cleanup-handle-retention.test.ts) validates that a cleanup which has already run stops retaining what it tore down
- [scripts/check-size.mjs](../scripts/check-size.mjs) gates per-entry gzip budgets
  using a temporary minified split build; standalone is measured from `dist/`
- [scripts/check-retention.mjs](../scripts/check-retention.mjs) re-checks that same reachability property against the built split and standalone bundles, where a minifier could otherwise undo it
- [scripts/check-doc-links.mjs](../scripts/check-doc-links.mjs) validates Markdown links and anchors
- [scripts/check-doc-snippets.mjs](../scripts/check-doc-snippets.mjs) type-checks opted-in doc snippets
- [scripts/check-inline-scripts.mjs](../scripts/check-inline-scripts.mjs) type-checks the no-bundler inline scripts
- [.github/workflows/ci.yml](../.github/workflows/ci.yml) runs the full gate in CI
- [package.json](../package.json) wires builds, tests, example smoke, `publint`, and `attw` into the release checks

The unit and browser projects cover the public surface, the core graph, the DOM
bindings (including anchored `when()` and keyed `each()`), and the islands
runtime — including the `onError` policy, all four activation strategies,
strategy validation, and the missing-API fallbacks.
Leak-focused tests, built-example browser smoke, a benchmark harness, gating
size budgets with an advisory size report, Markdown link and opt-in snippet
validation, a publish-contents gate, an HTML-sink source guard
(`npm run check:sinks`), and the gating cross-browser matrix round out the
validation (see
[Architecture](./architecture.md) for the tooling overview).

## 3. Source Tree Walkthrough

### Root module

Relevant files:

- [src/index.ts](../src/index.ts)

Responsibility:

- re-export the public API
- keep the package surface small and intentional

There is no hidden runtime in the root module. It is only a curated facade.

### Core layer

Relevant files:

- [src/core/index.ts](../src/core/index.ts)
- [src/core/types.ts](../src/core/types.ts)
- [src/core/signal.ts](../src/core/signal.ts)
- [src/core/memo.ts](../src/core/memo.ts)
- [src/core/effect.ts](../src/core/effect.ts)
- [src/core/batch.ts](../src/core/batch.ts)
- [src/core/root.ts](../src/core/root.ts)
- [src/core/cleanup.ts](../src/core/cleanup.ts)
- [src/core/untrack.ts](../src/core/untrack.ts)
- [src/internal/graph.ts](../src/internal/graph.ts)
- [src/internal/execution-context.ts](../src/internal/execution-context.ts)
- [src/internal/owner.ts](../src/internal/owner.ts)

#### `types.ts`

[src/core/types.ts](../src/core/types.ts) defines the shared vocabulary used everywhere else:

- `Cleanup`
- `MaybeCleanup`
- `Accessor<T>`
- `Setter<T>`
- `MaybeAccessor<T>`

These types are foundational because both the reactive layer and the DOM layer use them.

#### Cleanup and scope management

[src/core/cleanup.ts](../src/core/cleanup.ts) registers cleanup callbacks with the current owner.

It provides `onCleanup(cleanup)`.

How it works:

- `onCleanup()` appends into the active owner cleanup list
- owner teardown drains cleanup arrays in reverse order
- effect reruns reset owned children and per-run cleanups before executing again
- every owner cleanup and graph finalizer runs with neutral tracking and owner
  context, so teardown reads cannot subscribe an ambient computation and nested
  `onCleanup()` registration is ownerless

This gives the project owner-linked LIFO cleanup behavior.

#### `root()`

[src/core/root.ts](../src/core/root.ts) creates an owner boundary and gives you a `dispose()` function for the created scope.

It:

- creates an owner boundary
- it lets nested code register cleanups via `onCleanup()`
- it owns nested effects and memos created inside the root
- calling the returned dispose function tears down child owners and cleanups
- creating or registering owned work after disposal throws rather than detaching it

#### `signal()`

[src/core/signal.ts](../src/core/signal.ts) creates a tracked source node and returns:

- a getter
- a setter

It supports:

- reading the current value
- writing a raw value
- writing with an updater function
- dependency tracking
- `Object.is` equality no-op behavior
- subscriber notification
- graph propagation

#### `memo()`

[src/core/memo.ts](../src/core/memo.ts) creates a lazy cached computation.

It:

- tracks upstream sources when read
- caches its value
- becomes dirty or `check` when upstream sources change
- recomputes lazily on demand
- uses `Object.is` to avoid waking downstream subscribers when output is unchanged
- keeps serving the last cached value when read after its owner is disposed; a
  read throws only if the memo was disposed before it ever computed

#### `effect()`

[src/core/effect.ts](../src/core/effect.ts) creates an eager computation.

It behaves as follows:

- `fn` runs once immediately
- `onCleanup()` calls inside the effect are captured
- if `fn` returns a cleanup function, that cleanup is captured too
- Promise-returning callbacks are rejected because tracking and ownership are
  synchronous
- an error from the body or dependency checking disposes the effect and runs its
  owned cleanup; throwing memos remain directly retryable
- if an effect returns a cleanup but its owner closes before that cleanup can be
  registered, there is no live scope left to register it on, so the cleanup runs
  immediately rather than throwing or being dropped. The owner can close either
  inside the body or after it returns: the disposal check therefore has to
  happen after the PromiseLike check, because a returned function can carry a
  `then` getter that closes the owner while it is being inspected
- a rerun is abandoned before the body runs if the previous run's cleanup, or an
  upstream recompute during dependency checking, closed the effect's owner
- the effect reruns when tracked signals or memos change
- the runtime unsubscribes and resubscribes on each rerun
- queued reruns are deduplicated and flushed synchronously outside batches;
  the FIFO queue uses a forward cursor so wide fan-out drains in linear time
- the returned dispose function unsubscribes the effect and runs owned cleanups

#### `batch()` and `untrack()`

- [src/core/batch.ts](../src/core/batch.ts)
- [src/core/untrack.ts](../src/core/untrack.ts)

Behavior:

- `batch()` coalesces downstream effect work and flushes synchronously on outermost exit
- `untrack()` suppresses dependency collection without changing owner context
- both contexts end when their callback returns; they do not cross `await`

#### Graph and owner internals

- [src/internal/graph.ts](../src/internal/graph.ts)
- [src/internal/owner.ts](../src/internal/owner.ts)

These hold the runtime foundation:

- `SignalNode`, `MemoNode`, and `EffectNode`
- `clean`, `check`, `dirty`, `running`, and `disposed` states
- synchronous cursor-drained flush queue with effect deduplication
- nested owner tree disposal

This core is intentionally small.

### DOM layer

Relevant files:

- [src/dom/index.ts](../src/dom/index.ts)
- [src/dom/enhance.ts](../src/dom/enhance.ts)
- [src/dom/mount.ts](../src/dom/mount.ts)
- [src/dom/text.ts](../src/dom/text.ts)
- [src/dom/attr.ts](../src/dom/attr.ts)
- [src/dom/prop.ts](../src/dom/prop.ts)
- [src/dom/class-list.ts](../src/dom/class-list.ts)
- [src/dom/style.ts](../src/dom/style.ts)
- [src/dom/on.ts](../src/dom/on.ts)
- [src/dom/when.ts](../src/dom/when.ts)
- [src/dom/each.ts](../src/dom/each.ts)
- [src/dom/region.ts](../src/dom/region.ts)
- [src/internal/utils.ts](../src/internal/utils.ts)

#### `enhance()`

[src/dom/enhance.ts](../src/dom/enhance.ts) is the primary DOM helper.

It:

- creates a reactive root scope using `root()`
- runs a synchronous setup function against an existing DOM subtree and rejects
  PromiseLike results
- registers an exactly-once setup cleanup with that scope, so enclosing-owner
  disposal cannot bypass it
- returns a combined cleanup that first runs setup cleanup, then disposes the root scope

This is the key progressive-enhancement primitive.

#### `mount()`

[src/dom/mount.ts](../src/dom/mount.ts) is the "client owns this container" version of `enhance()`.

It clears existing container children before setup runs, then creates the same disposable root scope used by `enhance()`.

#### Reactive DOM write helpers

These all accept static values or `MaybeAccessor` values:

- [src/dom/text.ts](../src/dom/text.ts)
- [src/dom/attr.ts](../src/dom/attr.ts)
- [src/dom/prop.ts](../src/dom/prop.ts)
- [src/dom/class-list.ts](../src/dom/class-list.ts)
- [src/dom/style.ts](../src/dom/style.ts)

Behavior:

- `text()` writes `textContent`, replaces the target node's children with text, and updates when an accessor changes
- `attr()` sets or removes an attribute and updates when an accessor changes
- `prop()` writes a DOM property and updates when an accessor changes
- `classList()` patches controlled class names from string, array, or object-map values without removing unrelated classes
- `style()` patches controlled declarations from a CSS string or property object without removing unrelated inline styles
- static values remain one-shot writes, avoid effect allocation, and return a no-op cleanup

Accessor values are bound through effects. Inside `enhance()` or `root()` those effects are scope-owned automatically; outside a scope, keep and call the returned cleanup.

#### `on()`

[src/dom/on.ts](../src/dom/on.ts):

- adds an event listener
- returns a cleanup function that removes it
- registers that cleanup with the current owner scope when called inside `enhance()` or `root()`
- infers native event types and the listener `this` target in TypeScript,
  while arbitrary event names fall back to `Event`

This pairs naturally with `enhance()` and the cleanup scope behavior.

#### `when()` and `each()`

- [src/dom/when.ts](../src/dom/when.ts)
- [src/dom/each.ts](../src/dom/each.ts)
- [src/dom/region.ts](../src/dom/region.ts) (shared anchored-region helpers)

Both are anchored DOM region operators that take an explicit `parent`, insert a
pair of comment anchors, and return a region cleanup:

- `when(parent, condition, render, fallback?, options?)` runs a controlling
  effect that tracks `condition`. It re-renders only when the boolean flips, and
  the active branch lives in its own owner scope that is disposed on swap.
- `each(parent, list, key, render, options?)` renders one owner scope per item
  and reconciles with start/end synchronisation plus a keyed map for the middle
  (no longest-increasing-subsequence pass): persistent keys keep their DOM
  (moved as needed), new keys mount in list order, and removed keys dispose. A
  row render receives live item/index accessors backed by small row signals, so
  same-key replacements and reorders update without re-running render.
- Row placement uses native `ParentNode.moveBefore()` when available to preserve
  connected-element state; WebKit takes the `insertBefore()` ordering fallback.
- Branch and row scopes are parented to the owner captured when the operator
  runs — not to the controlling effect — so they survive effect reruns and are
  torn down when the surrounding scope disposes. `region.ts` builds them with
  `getOwner()` + `runWithOwner()` + `root()`, registers node removal as an owner
  cleanup, and untracks the render so it never subscribes the controlling effect.
  A pre-insertion commit check disposes and rejects an incoming scope when its
  own render has already disposed the region, preventing detached-anchor writes
  while preserving rollback cleanup errors.
- Both operators register their returned idempotent teardown with that captured
  owner. Either explicit or owner disposal clears the handle's render, item,
  scope, and DOM references after best-effort teardown.

### Islands layer

Relevant files:

- [src/islands/index.ts](../src/islands/index.ts)
- [src/islands/types.ts](../src/islands/types.ts)
- [src/islands/runtime.ts](../src/islands/runtime.ts)
- [src/islands/scan.ts](../src/islands/scan.ts)
- [src/islands/props.ts](../src/islands/props.ts)
- [src/islands/strategies.ts](../src/islands/strategies.ts)
- [src/internal/scheduler.ts](../src/internal/scheduler.ts)

#### Public surface

[src/islands/index.ts](../src/islands/index.ts) intentionally exposes only:

- `createIslandRuntime`
- public islands types

That keeps the host contract simple and prevents leaking internal runtime details into the consumer API.

#### Island types

[src/islands/types.ts](../src/islands/types.ts) defines:

- activation strategies: `load`, `idle`, `visible`, `media`
- `IslandInit`
- flexible accepted module shapes
- runtime options
- runtime public methods

Important detail:

- the runtime accepts `init` exports, default function exports, and default objects with `init`

That makes island modules flexible without making the runtime host-specific.

#### `createIslandRuntime()`

[src/islands/runtime.ts](../src/islands/runtime.ts) is the heart of the islands layer.

Internally it keeps several maps and sets:

- `hydrated`: elements that completed initialization
- `active`: cleanup functions for hydrated islands
- `pending`: the latest per-element hydration task
- `scheduled`: cancellation functions for deferred activations
- `tokens`: monotonic guards to ignore stale module resolutions

Key internal functions:

- `normalizeIslandInit()`: accepts multiple module shapes
- `generationCleanup()`: gives scan handles a weak element reference and severs
  their runtime callback after the first call
- `disposeElement()`: generation-checks cleanup handles, cancels scheduling, runs
  active cleanup, and invalidates pending work
- `hydrate()`: loads a module, runs synchronous `init()`, accepts cleanup or a
  nullish no-cleanup result, and rejects Promises and other return values
- `schedule()`: chooses the right activation strategy
- `scan()`: finds island elements, schedules each one, and returns an idempotent
  cleanup that clears its generation-cleanup array before disposal
- `destroy()`: disposes all tracked island generations; retained scan handles
  keep only weak references to those elements

#### Scanning and prop parsing

- [src/islands/scan.ts](../src/islands/scan.ts)
- [src/islands/props.ts](../src/islands/props.ts)

`collectIslands()`:

- checks the root itself
- checks matching descendants
- deduplicates with a `Set`

`parseJsonAttribute()`:

- reads a JSON attribute
- returns a fallback if missing
- throws if present JSON is malformed

That gives missing props a useful default while routing malformed configuration
through scheduled `onError` (or a direct `hydrate()` rejection).

#### Activation strategies

[src/islands/strategies.ts](../src/islands/strategies.ts) contains the deferred hydration policy:

- `load`: microtask scheduling through [src/internal/scheduler.ts](../src/internal/scheduler.ts)
- `idle`: `requestIdleCallback`, optionally bounded by `idleTimeout`, with
  a `setTimeout()` fallback
- `visible`: `IntersectionObserver`, optionally configured by
  `visibleRootMargin`
- `media`: `matchMedia`

This file is a good example of the package style:

- keep the public API small
- keep host behavior declarative through attributes and options
- hide platform-specific branching inside internal helpers

## 4. Runtime Capabilities at a Glance

The runtime provides:

- `signal()`, `memo()`, `effect()`, `batch()`, and `untrack()` backed by the core graph
- `onCleanup()` backed by owner-managed LIFO cleanup
- `root()` as an owner-linked disposable cleanup boundary
- `enhance()` as a disposable setup scope and `mount()` as an owned-root scope
- `on()` returning listener cleanup and registering it with the current owner scope when present
- reactive `text()`, `attr()`, `prop()`, `classList()`, and `style()` bindings for accessor values, with direct cleanup returns
- anchored `when()` conditional regions and keyed `each()` list regions, with owner-scoped disposal
- islands scanning, scheduling, hydration guards, explicit disposal, retry-after-failure, and the `onError` reporting path

The `examples/` directory holds eight Vite examples — each with a real
`index.html` plus entry modules, served by `npm run examples:dev` — plus two
static no-bundler demos under `examples/no-bundler/` (`cdn-esm-sh`,
`static-dropin`) that load the real built artifact over a tiny static server
(`npm run examples:static`).

## 5. Usage Patterns

The consumer-facing usage patterns — enhancing existing HTML, mounting an owned
container, the DOM bindings, conditionals and keyed lists, islands, and sharing
state across entry points — live in the task-oriented guides rather than here,
so they stay in one place:

- [Getting Started](./getting-started.md) — the enhance / mount / islands walkthrough
- [DOM Guide](./dom.md) — every binding plus the `when()` / `each()` operators
- [Recipes](./recipes.md) — counters, toggles, forms, delegated events, shared state
- [API Reference](./api.md) — the full signature list

## 6. A Practical "How It Is Built" Call Flow

Here is a useful way to read the codebase from top to bottom.

### Enhancement call flow

1. Consumer imports from [src/index.ts](../src/index.ts) or [src/dom/index.ts](../src/dom/index.ts).
2. `enhance(root, setup)` in [src/dom/enhance.ts](../src/dom/enhance.ts) creates a root scope via [src/core/root.ts](../src/core/root.ts).
3. `root()` uses [src/internal/owner.ts](../src/internal/owner.ts) to create an owner boundary.
4. The `setup()` callback attaches listeners or writes DOM.
5. Any `onCleanup()` calls made inside the scope register teardown work.
6. Setup-returned cleanup is registered with the root through an exactly-once
   wrapper. The explicit handle runs it before root disposal; enclosing-owner
   disposal reaches the same wrapper through the owner tree.

This path is test-covered.

### Island runtime call flow

1. Consumer calls `createIslandRuntime()` from [src/islands/runtime.ts](../src/islands/runtime.ts).
2. `scan()` uses [src/islands/scan.ts](../src/islands/scan.ts) to collect matching elements.
3. Each element goes through `schedule()`.
4. `schedule()` delegates to [src/islands/strategies.ts](../src/islands/strategies.ts).
5. When the chosen strategy fires, `hydrate()` resolves the module.
6. `normalizeIslandInit()` accepts a few export shapes.
7. The synchronous island `init()` runs with the element and parsed props from [src/islands/props.ts](../src/islands/props.ts).
8. The returned cleanup is stored in `active` when its generation is current;
   a stale resolved module never calls `init()`.
9. `destroy()` or per-element disposal invalidates that generation and runs its
    available cleanup; old cleanup handles cannot affect replacements.

## 7. Sharp Edges to Keep in Mind

These are the most important limitations to keep in mind when building against
the runtime:

- islands background error handling reports through `onError` (defaulting to `console.error`); direct `hydrate()` calls reject to the caller instead
- `each()` keys must be unique; duplicates throw before reconciliation. A row's
  `render` runs once per key, while its item and index accessors update for
  same-key data replacements and reorders
- update timing is synchronous: outside `batch()` every signal write flushes
  its dependent effects before the next statement runs, while writes made
  inside a running effect (or any tracked computation) are queued and
  deduplicated until the outermost run completes. Event handlers are not
  auto-batched — wrap multi-write handlers in `batch()`

The safest way to use the runtime is:

- use `enhance()` for setup/cleanup scoping
- use `on()` for listener lifecycle; inside `enhance()` it is scope-owned automatically, outside a scope keep the returned cleanup
- use `signal()`, `memo()`, and `effect()` for core reactive state and side effects
- use DOM write helpers for targeted one-shot writes or live accessor bindings, and keep the returned cleanup when binding outside an owner scope
- use `when()` and `each()` for conditional and keyed-list DOM regions
- use islands for host-agnostic delayed activation

## 8. Static-Site-Generator Integration

Pairing `domjuggler` with a static site generator (Eleventy, Astro, Hugo,
Jekyll, or any Markdown-plus-templates tool) is one of its most natural uses,
but the integration story is deliberately host-level and generic — the runtime
ships no generator-specific helpers. The consumer-facing guidance lives in the
task docs rather than in this maintainer walkthrough:

- the [README](../README.md) "Notes" and the [Architecture](./architecture.md)
  enhancement-first rule for where a region's markup comes from
- [Choosing `enhance()` vs `mount()`: the SSR boundary](./dom.md#choosing-enhance-vs-mount-the-ssr-boundary)
- [Browser without a bundler](./browser-without-bundler.md) for loading the
  built artifact from a generator's assets tree (CDN, single-file drop-in, or
  import map)

## 9. Suggested Reading Order for the Repo

If you are onboarding a teammate, this order works well:

1. [README.md](../README.md)
2. [src/index.ts](../src/index.ts)
3. [src/core/cleanup.ts](../src/core/cleanup.ts)
4. [src/core/root.ts](../src/core/root.ts)
5. [src/dom/enhance.ts](../src/dom/enhance.ts)
6. [src/islands/runtime.ts](../src/islands/runtime.ts)
7. [tests/browser/smoke.browser.test.ts](../tests/browser/smoke.browser.test.ts)
8. [src/internal/graph.ts](../src/internal/graph.ts)
9. [src/internal/owner.ts](../src/internal/owner.ts)

That order lets you understand:

- the public intent
- the cleanup model
- the progressive-enhancement story
- the islands runtime
- the reactive core internals
