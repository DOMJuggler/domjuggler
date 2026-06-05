# domjuggler Plan

## Goal

Build `domjuggler` as a tiny, TypeScript-only, browser-first client-side runtime for:

- fine-grained reactivity
- DOM-first progressive enhancement
- many small client entry points
- an islands architecture for interactive regions

Its primary target is server-rendered content — pages and apps from any static
site generator or backend. JavaScript-owned single-page apps (`mount()` plus
`when()`/`each()`) are also possible, but are a secondary path rather than the
primary focus, so the runtime is not tied to static sites. It is a rendering and
reactivity runtime rather than a full framework: v1 ships no router, so SPA
navigation is bring-your-own (see "It will not, in v1" below). It should feel
closer to Solid's reactive model than to a VDOM framework, but stay smaller,
more direct, and more HTML-first.

## Current Status

This document now reflects the actual implementation state of the repository.

What already exists in the repo:

- `package.json` with ESM-only package metadata, manual `exports`, and npm-oriented scripts
- project `.npmrc` with `min-release-age=4`
- `tsconfig.json` and `tsconfig.build.json` with strict TypeScript settings
- `tsdown.config.ts` with multi-entry, minified ESM library output targeting the browser
- `vitest.config.ts` with separate unit and browser projects
- `biome.json` with unified formatting and linting rules
- public source entry points under `src/core`, `src/dom`, and `src/islands`
- split learning docs under `docs/`
- example READMEs under `examples/`
- `AGENTS.md` with short contributor and coding-agent guidance
- lightweight unit and browser coverage for exports, core reactivity, cleanup ownership, and islands lifecycle smoke cases
- generated `dist/` output verified against the manual export map

Important state note:

- the core runtime is now backed by `src/internal/graph.ts` and `src/internal/owner.ts`
- `signal`, `memo`, `effect`, `batch`, `root`, `onCleanup`, and `untrack` now have real dependency tracking, lazy memo caching, effect reruns, batching, owner disposal, and untracked reads
- `text`, `attr`, `prop`, `classList`, and `style` now subscribe through effects when passed accessor values and return cleanup functions
- `on` now returns event-listener cleanup and registers it with the current owner scope when present
- `mount` now clears existing children before setup and creates an owned disposable root scope
- `when` and `each` are now anchored DOM region operators: paired comment anchors, one owner scope per active branch or row, keyed list reconciliation with DOM moves, and owner-linked disposal of removed branches and rows (shared helpers live in `src/dom/region.ts`)
- the islands runtime is now feature-complete, including the `onError` reporting path
- `enhance` establishes a disposable root cleanup scope, and the islands runtime has cancel/retry guards plus a complete `onError` path; Milestone 2 (DOM bindings) is complete, the Post-Milestone 2 Reactive Contract Review is complete (keep-all verdict, recorded below), and Milestone 3 (islands runtime) is now complete, and Milestone 4 (seven runnable examples and shared state) is complete, and Milestone 5 (hardening — size-reporting script, publish-contents gate, leak-focused tests, opt-in cross-browser matrix, and a benchmark harness; dev guards deferred) is now complete, so the remaining work is Milestone 6 (release documentation polish)

### Planning update: April 26, 2026

The latest code review produced these concrete planning notes, which were folded into the Milestone 1 implementation contract:

- the package surface and build/publish setup are in good shape, and the build, tests, `publint`, and `attw` checks are still healthy
- the earlier `root()` and `effect()` scaffolds did not yet provide real owner-linked disposal, so effect-owned cleanup needed to become owned by a surrounding root
- scheduled island hydration still needs an `onError` or equivalent catch path so background failures do not escape as unhandled promise rejections
- `prop()` needed a more practical DOM-facing type shape before the reactive DOM layer was expanded
- README and plan-adjacent status notes need to stay aligned with the actual check results and current milestone state
- core runtime policies for memo equality, re-entrancy, and effect errors should be treated as Milestone 1 inputs, not left to incidental implementation choices
- DOM API contracts for `mount`, `when`, `each`, `classList`, and first-write text behavior should be decided before examples depend on the current placeholders
- the graph design notes are a target, and the policy decisions below are now the implemented baseline for core behavior and tests

## Product Definition

`domjuggler` is not a framework-specific runtime and not a site generator adapter.

It will:

- ship as ESM
- target modern browsers
- expose small, tree-shakeable subpath exports
- work well when enhancing existing HTML
- support self-rendered islands where needed
- support shared state across multiple entry points through standard ESM imports

It will not, in v1:

- include generator-specific helpers
- include templating-engine integration
- require JSX
- require a compiler
- use a VDOM
- include routing
- include SSR-specific hydration logic beyond generic island bootstrapping

## 2026 Tooling Decision

### Recommendation

Use this stack:

- package manager for this repo: `npm`
- code style: `Biome`
- library build tool: `tsdown`
- type checking: `typescript`
- tests: `vitest`
- browser smoke tests: `vitest` Browser Mode
- package validation: `publint`
- type export validation: `@arethetypeswrong/cli`
- publishing: manual `npm publish` from a local machine (no CI/CD, no trusted publishing)

### Why `tsdown`

After checking current official docs, `tsdown` is the best fit for this library:

- it is explicitly built for libraries, not apps
- it is powered by Rolldown and positioned as the future foundation for Vite library mode
- it handles declaration generation, multiple output formats, multiple entry points, package validation hooks, and library-oriented configuration
- it has starter templates, but we should scaffold manually because `domjuggler` has a very specific public API shape

This is a better fit than Vite for `domjuggler` because we are not building an app shell or depending on a dev server as the center of the workflow.

### Why not `tsup`

`tsup` still exists, but its own GitHub README now warns that it is not actively maintained and recommends `tsdown`. That makes it a poor choice for a new library in 2026.

### Why not Vite library mode as the primary tool

Vite library mode is still good for browser-oriented libraries, but Vite's own docs now say that for advanced build flows or non-trivial library work you can use `tsdown` or Rolldown directly.

`domjuggler` needs:

- multiple public entry points
- careful export maps
- small runtime-focused outputs
- tight package validation
- a library-first build, not an app-first build

That points to `tsdown` as the better primary choice.

### Important caveat

`tsdown` docs still describe Rolldown as beta. My recommendation is:

- use `tsdown` now
- keep the build config simple
- avoid experimental auto-generated exports at first
- keep a clean fallback path to Rollup/Vite if a beta issue blocks release

This is an inference from the current docs: the direction is clearly toward `tsdown`, but the safest setup is still the least magical one.

## Package Strategy

### Format

Publish `domjuggler` as:

- ESM only
- `"type": "module"`
- manual `exports` map
- no CommonJS in v1

Reason:

- the library is browser-first
- ESM is the natural format for modern static sites and island entry points
- avoiding CJS keeps the package smaller and the API surface cleaner

### Public entry points

Expose these subpaths:

- `domjuggler`
- `domjuggler/core`
- `domjuggler/dom`
- `domjuggler/islands`

Do not expose internal modules in v1.

### Build output policy

Use bundled-per-entry ESM output first, not unbundle mode.

Reason:

- the public surface is small and intentional
- bundled public entries keep package shape stable
- internals stay private
- we can switch to unbundle mode later if we want to expose deeper module structure

The published output is **minified** (`minify: true` in `tsdown.config.ts`, using
tsdown's native Oxc minifier) with sourcemaps retained. domjuggler requires no
bundler, so consumers load these files directly in the browser and download
exactly this output; minifying it is the right default rather than deferring
minification to a consumer build step. Public export names are preserved; only
internal locals are mangled. The `npm run size` report measures this minified
output.

### Supply-chain guard

Use npm's package age gate in project config:

- set `min-release-age=4` in `.npmrc`

Reason:

- it reduces exposure to brand-new registry publishes during local install
- it is small, explicit, and enforced by npm itself

### Browser target

Do not let the build target accidentally follow Node defaults.

Instead:

- set `platform: "browser"`
- set an explicit modern target in `tsdown`

Recommended initial target:

- `es2022`

That is modern enough for module-based static sites and conservative enough for direct browser use.

## Repo Structure

```text
domjuggler/
  src/
    core/
      index.ts
      signal.ts
      memo.ts
      effect.ts
      batch.ts
      root.ts
      cleanup.ts
      types.ts
      untrack.ts
    dom/
      index.ts
      enhance.ts
      mount.ts
      text.ts
      attr.ts
      prop.ts
      class-list.ts
      style.ts
      on.ts
      bind.ts
      when.ts
      each.ts
      region.ts
    islands/
      index.ts
      runtime.ts
      strategies.ts
      props.ts
      scan.ts
      types.ts
    internal/
      graph.ts
      owner.ts
      scheduler.ts
      utils.ts
    index.ts
  tests/
    unit/
      exports.test.ts
      core-reactivity.test.ts
    browser/
      smoke.browser.test.ts
      dom-bindings.browser.test.ts
      regions.browser.test.ts
  examples/
    enhance-basic/
    islands-basic/
    multi-entry-shared-state/
  docs/
    README.md
    getting-started.md
    core.md
    dom.md
    api.md
    recipes.md
    lifecycle-and-cleanup.md
    architecture.md
    islands.md
    technical-tutorial.md
    technical-deep-dive.md
  AGENTS.md
  package.json
  tsconfig.json
  tsconfig.build.json
  tsdown.config.ts
  vitest.config.ts
  README.md
```

## Current Scaffold Review

The current scaffold is aligned with the intended package boundary:

- `src/core` is isolated from browser-specific APIs
- `src/dom` contains DOM-first helpers
- `src/islands` is host-agnostic and based on generic data attributes
- `package.json` exports only the public entry points
- the root entry point now uses curated named exports instead of `export *`
- islands internals are no longer exported from the public islands entry point

Only one gap remains, and it is documentation, not runtime:

- the islands runtime is now complete — scheduling cancellation, explicit disposal, retry-after-failure, the `onError` reporting policy, and browser coverage for all four activation strategies — and the Milestone 4 examples are complete (seven runnable examples), and the Milestone 5 hardening pass is complete (bar the deferred dev guards), so the remaining gap is the Milestone 6 release documentation polish

`when` and `each` are no longer scaffolds: they are anchored DOM region operators with paired comment anchors, per-branch/per-row owner scopes, and keyed list reconciliation, covered by browser tests in `tests/browser/regions.browser.test.ts`.

The core runtime is no longer placeholder-only:

- `graph.ts` now implements signal/memo/effect dependency tracking, lazy memo recomputation, effect queue deduplication, batching, `untrack`, equality guards, and re-entrancy/error handling
- `owner.ts` now implements the owner tree, per-run cleanup reset, child-owner disposal, and graph finalizers
- focused unit tests now cover the initial core behavior expected for Milestone 1

The repository now has the right publish-oriented shape, a complete reactive core, a complete DOM layer, a complete islands runtime, and the Milestone 5 hardening tooling — the DOM and islands work that earlier drafts of this section listed as later milestones is done. Only the Milestone 6 documentation polish remains before the first publish.

## API Design

## `core`

Primary primitives:

- `signal<T>(initial)`
- `memo<T>(fn)`
- `effect(fn)`
- `batch(fn)`
- `root(fn)`
- `onCleanup(fn)`
- `untrack(fn)`

Shape:

```ts
const [count, setCount] = signal(0)
const doubled = memo(() => count() * 2)

effect(() => {
  console.log(doubled())
})
```

Naming and public shape:

- v1 intentionally uses short primitive names: `signal`, `memo`, `effect`, `root`, `batch`, and `untrack`
- do not rename these to Solid-style `createSignal` / `createEffect` forms unless the public API is deliberately revisited
- `Setter<T>` returns the updated value, matching the current public type shape
- v1 should not expose custom equality options for `signal()` or `memo()`; both use `Object.is`
- function-valued signals use the Solid-style setter convention: `setValue(() => nextFn)`

Design rules:

- reads register dependencies automatically
- writes notify only affected computations
- memo values are lazy and cached
- batching coalesces downstream work
- owner scopes handle disposal and cleanup

### Reactive execution model

Use a hybrid push-pull graph in v1:

- signal writes synchronously mark downstream computations dirty
- memos stay lazy and recompute on next read
- effects rerun synchronously when the outermost batch flushes
- the core runtime should not depend on microtask scheduling for correctness

Additional rules:

- `batch()` flushes synchronously when the outermost batch exits
- signal writes outside `batch()` flush pending downstream effects synchronously before the setter returns
- `signal` equality uses `Object.is`, so setting the same value is a no-op
- memo recomputation compares the next value with the previous cached value using `Object.is`
- when a recomputed memo is equal to its previous value, downstream `check` subscribers should not recompute solely because of that memo
- memo recomputation must collapse diamond dependencies so each memo recomputes at most once per flush
- circular reactive updates are user error; the runtime should guard direct re-entrant execution and fail loudly
- custom equality functions are out of scope for v1; revisit only if real examples need them

### Internal graph design

Define the internal runtime around three node families before coding behavior:

- `SignalNode<T>` stores the current value plus downstream subscribers
- `MemoNode<T>` stores a cached value, its compute function, upstream sources, downstream subscribers, and owner linkage
- `EffectNode` stores its effect function, upstream sources, owner linkage, current cleanup list, and queue state

Core graph rules:

- computations track bidirectional source/subscriber edges so re-execution can fully unsubscribe and resubscribe on each run
- node state should distinguish at least `clean`, `check`, `dirty`, `running`, and `disposed`
- signal writes mark downstream memos and effects dirty synchronously
- memos do not eagerly recompute on write; they transition to dirty and pull lazily on next read
- when a dirty or `check` memo recomputes, equal output must not wake downstream effects
- effects are the only nodes that enter the synchronous flush queue
- the synchronous flush queue must deduplicate scheduled effects so a downstream effect runs at most once per flush
- circular self-triggered execution should throw instead of silently recursing

This keeps the implementation small while still supporting lazy memos, eager effects, and predictable disposal.

State semantics:

- `clean` means the node is known up to date
- `dirty` means the node itself is definitely stale and must recompute before it can be read or executed again
- `check` means an upstream memo may have changed, so the node must verify upstream state before deciding whether it actually needs to recompute
- `running` means the node is currently executing and should reject direct re-entrant execution
- `disposed` means the node has been torn down and should not participate in tracking or scheduling

For diamond graphs, prefer `check` over eager `dirty` propagation through memo-to-memo edges:

- direct signal writes can mark immediate memo subscribers dirty
- downstream memo and effect subscribers of those memos should usually move to `check`
- when a `check` node is read or flushed, it first brings upstream memos current and only recomputes if an upstream value actually changed
- this is the mechanism that avoids duplicate recomputation across shared memo branches

### Ownership and disposal model

The owner tree should be real, not just an implementation detail:

- every `root`, `memo`, and `effect` executes under an owner
- owners form a parent-child tree when created inside an existing owner
- disposing an owner disposes child owners depth-first and then runs its own cleanups in reverse registration order
- graph finalizers are an internal exception: they run before child owners and user cleanups so disposed nodes leave dependency sets before cleanup code can trigger more reactive work
- nested `root()` calls are allowed and become child owners of the current owner unless there is no active owner
- an inner root's returned dispose function may tear it down early; later parent disposal must treat that subtree as already disposed

### Effect lifecycle

Keep the current public shape of `effect(fn)` returning a dispose function, and make its runtime semantics explicit:

- `effect(fn)` runs immediately once when created
- before each rerun, the runtime unsubscribes previous dependencies and runs the previous execution's cleanups
- batching coalesces reruns, but does not defer cleanup beyond the moment an effect actually reruns
- `onCleanup()` remains the primary per-run cleanup hook
- if an effect callback returns a function, that function is also registered as a per-run cleanup convenience
- the returned dispose function unsubscribes the effect from the graph, disposes owned children, and runs the latest cleanups
- `untrack()` temporarily suppresses dependency collection without changing owner context

Re-entrancy and execution context notes:

- use a global active-computation / owner stack for dependency collection and owner context
- use a per-node `running` flag for direct re-entrant execution and cycle detection
- keep those responsibilities separate so nested effects and nested owners remain easy to reason about
- direct re-entrant execution of the same memo or effect while it is already `running` must throw immediately
- an effect that writes to a signal it also reads should be queued for a later pass in the same outer flush, not recursively executed in place
- self-triggering effects are allowed only if they settle; the outer flush should keep an internal update-depth counter and throw after a fixed limit
- the depth limit is an internal safety circuit, not a public scheduling API

### Core error policy

Do not add Solid-style owner error boundaries in v1.

Initial v1 behavior:

- errors thrown during `effect()` creation bubble out of `effect()`
- an effect whose initial run throws is disposed before the error propagates, so the graph never keeps a half-initialized effect
- errors thrown by effects during a flush are collected while the queue drains, including effects scheduled during that drain, up to the update-depth limit
- after the flush queue stops draining, the first collected error is rethrown
- an effect whose callback throws is disposed after clearing partial subscriptions, disposing owned children, and running any cleanups registered before the throw
- errors thrown by memo computation bubble to the reader
- when a memo throws, its previous cached value is not replaced and the memo remains dirty so a later read can retry
- cleanup errors bubble from explicit dispose calls; cleanup errors produced by effect reruns are treated as effect execution errors

## `dom`

This layer must be enhancement-first.

Primary APIs:

- `enhance(root, setup)`
- `mount(root, setup)`
- `text(node, value)`
- `attr(node, name, value)`
- `prop(node, name, value)`
- `classList(node, value)`
- `style(node, value)`
- `on(node, type, handler, options?)`
- `when(parent, condition, render, fallback?, options?)`
- `each(parent, list, key, render, options?)`

Example:

```ts
enhance(root, () => {
  text(label, () => String(count()))
  on(button, "click", () => setCount((value) => value + 1))
})
```

Design rules:

- no VDOM
- no full-subtree rerender on simple state changes
- preserve existing server-rendered HTML wherever possible
- prefer anchored DOM updates for conditionals and lists
- every mount/enhancement scope must be disposable

### `enhance` vs `mount`

Treat these as distinct concepts:

- `enhance(root, setup)` preserves existing server-rendered DOM and attaches behavior to it
- `mount(root, setup)` is reserved for roots that the client runtime owns
- `mount` should clear existing container children synchronously before `setup` runs
- `enhance` must never clear or replace a container implicitly; it only mutates nodes the setup targets directly
- both APIs still create a disposable root scope and should share ownership internals where possible

### DOM update strategy

Current simple DOM binding behavior:

- `text`, `attr`, `prop`, `classList`, and `style` should wrap dynamic accessors in effects
- static values should remain one-shot writes and avoid effect allocation
- DOM write helpers should return cleanup functions; static values return a no-op cleanup
- class and style helpers should patch controlled names without removing unrelated existing DOM state

Implemented DOM region behavior:

- `when` uses paired comment anchors to own a precise DOM region for branch swaps
- `each` uses the same anchored region model plus keyed reconciliation with DOM moves where possible
- conditionals and lists update within the existing enhancement scope rather than returning inert arrays
- dynamic list and conditional regions dispose child owners when DOM leaves the anchored region
- region teardown is best-effort: a throwing branch/row cleanup does not stop other scopes from disposing or anchors from being removed, and the first error is rethrown

### DOM API decisions for v1

Anchored regions:

- `when()` and `each()` are DOM operators, not value-returning helpers
- both helpers should take an explicit parent node and insert paired comment anchors into that parent
- both helpers return a cleanup function for the owned region
- `options.before` may specify the child node before which the region is inserted; otherwise append to the parent
- render callbacks return `Node`, `DocumentFragment`, or a readonly array of `Node`
- do not use owner-context lookup or an implicit current parent in v1

`classList()` semantics:

- all input shapes patch only controlled class names using `classList.toggle`
- object-map input is the primary boolean-state shape
- string and array input control their listed classes and preserve unrelated SSR, user-authored, and third-party classes
- full class replacement is not part of `classList()`; set `element.className` directly when taking full ownership of a node's classes

`text()` semantics:

- calling `text(node, value)` is an explicit binding and performs an initial write
- `text()` owns the target node's text content and replaces child nodes with text
- this may replace SSR-rendered text for that targeted node; this is acceptable in v1
- preserving existing HTML means `enhance()` does not clear or rerender roots by default, not that every targeted binding skips its first write
- do not add a `trustInitial` or "skip first paint" option in v1 unless real examples show it is necessary

Other DOM API choices:

- no ref or element-binding helper in v1; query elements inside `enhance(root, setup)` with normal DOM APIs
- `prop()` should accept real DOM elements naturally, including indexed IDL properties such as `HTMLInputElement['value']`
- `style()` patches controlled declarations for both object values and CSS declaration strings; full `cssText` replacement is direct DOM work
- style object keys may be camelCase, kebab-case, or CSS custom properties
- static DOM helper values stay one-shot writes; only accessor values allocate effects

Initial `each` reconciliation strategy:

- use a small keyed algorithm built around forward/backward head-tail matching plus a keyed lookup fallback
- prefer correctness and common-case linear performance over a more complex LIS-based move minimization pass
- arbitrary reorders should still be correct, even if the first implementation performs more DOM moves than an LIS-based reconciler
- revisit LIS only if benchmarks show reorder-heavy workloads justify the extra bytes and complexity

## `islands`

This layer must stay host-agnostic so any static-site generator or other host can consume it.

Primary API:

```ts
createIslandRuntime({
  selector: "[data-island]",
  resolve: (name) => import(`/assets/islands/${name}.js`),
  getProps: (el) => JSON.parse(el.getAttribute("data-props") ?? "{}"),
}).start()
```

Island module contract:

```ts
export function init(el: Element, props: unknown): void | (() => void)
```

Runtime option for background failure reporting (implemented in Milestone 3):

```ts
onError?: (error: unknown, element: Element, name: string | null) => void
```

Supported activation strategies in v1:

- `load`
- `idle`
- `visible`
- `media`

Recommended generic DOM contract:

- `data-island="accordion"`
- `data-client="visible"`
- `data-props='{"open":0}'`

Design rules:

- one island must not block another
- repeated scans must not double-init the same island
- island modules may return cleanup functions
- cleanup should run when an island is explicitly disposed
- runtime should be small and optional

### Islands lifecycle and errors

Keep the public islands surface intentionally small:

- expose `createIslandRuntime` and public types
- keep prop parsing, scanning, and scheduling helpers internal

Lifecycle rules:

- `load` strategy scheduling must be cancelable
- failed hydration attempts must not poison future retries
- explicit scan cleanup or `destroy()` must dispose active cleanup if hydration already completed
- token guards around async hydration are a runtime guarantee: stale async results must not initialize disposed islands, and stale returned cleanups must run promptly
- `scan(root)` is both discovery and ownership; the cleanup returned by a scan disposes the elements that scan discovered
- overlapping scans may therefore have overlapping ownership, and either returned cleanup may dispose a shared discovered island
- repeated scans still must not double-initialize an already hydrated or pending island
- direct `hydrate()` calls may reject on failure
- scheduled background hydration should flow through `onError`, defaulting to `console.error`
- `onError` should receive the thrown value, host element, and resolved island name when available

Error policy:

- direct `hydrate(element)` is caller-owned and should reject or throw directly without invoking `onError`
- `start()` and `scan()` scheduled paths should report per-island background failures through `onError`
- background failures include rejected `resolve()`, thrown or rejected `init()`, thrown `getName()`, thrown `getProps()`, thrown `getStrategy()`, thrown `getMediaQuery()`, and cleanup thrown while disposing a stale async init result
- selector/root collection errors may bubble from `scan()` because they are configuration errors, not per-island hydration failures
- cleanup errors from caller-invoked scan cleanup or `destroy()` bubble to the caller in v1
- `onError` runs in the same synchronous turn or promise continuation that observes the error; the runtime should not add an extra reporting delay

## Shared State Model

Do not build a separate global store system in v1.

Use normal ESM imports for shared state:

```ts
// counter-store.ts
export const [count, setCount] = signal(0)
```

If two entry points import the same module URL, they share the same state.

This is enough to support:

- many entry points on one page
- multiple islands sharing state
- future static-site integration

## TypeScript Rules

Use strict TypeScript from the start.

Recommended compiler settings:

- `strict: true`
- `noUncheckedIndexedAccess: true`
- `exactOptionalPropertyTypes: true`
- `verbatimModuleSyntax: true`
- `isolatedDeclarations: true`
- declaration output enabled through the build

`isolatedDeclarations` is worth enabling early because it forces cleaner public typings and matches how modern declaration tooling wants libraries to behave.

## Size and Performance Targets

Use these as scope guardrails for v1. They are **soft targets, not release
gates** — small size matters, but no build or check should fail purely because
an entry exceeds them:

- `core` should aim to stay under roughly `2 KB` gzipped
- `dom` should aim to stay under roughly `3 KB` gzipped
- `islands` should aim to stay under roughly `2 KB` gzipped

Size is measured, not gated. Add a **size-reporting script** (Milestone 5) that
prints the gzipped (and raw) size of each published entry — `core`, `dom`,
`islands`, and the root — so we always know exactly how big the library is and
can watch it over time. Rules for it:

- it reports; it never fails. Do not wire a size threshold into `check:ci` as a
  pass/fail gate, and do not describe `check:ci` as enforcing size.
- it should be runnable on demand (e.g. `npm run size`) and may also print its
  table during `check:ci` purely as informational output.
- keep the measurement honest: report the real built `dist/` output, gzipped, so
  the numbers match what a consumer downloads.

Performance focus areas:

- avoid double recomputation through diamond dependency graphs
- keep signal-to-effect propagation synchronous and small
- keep keyed list reconciliation linear in the common case
- validate these claims with targeted benchmarks before calling the package release-ready

## Current Tooling Configuration

The scaffold currently uses:

- `@biomejs/biome` `2.4.10`
- `tsdown` `0.21.7`
- `typescript` `6.0.2`
- `vitest` `4.1.2`
- `@vitest/browser-playwright` `4.1.2`
- `playwright` `1.59.1`
- `publint` `0.3.18`
- `@arethetypeswrong/cli` `0.18.2`

Current package scripts:

- `build`
- `dev`
- `examples:dev`
- `examples:build`
- `lint`
- `lint:fix`
- `typecheck`
- `typecheck:examples`
- `test` (full suite: unit + browser on Chromium + Firefox + WebKit)
- `test:unit`
- `test:watch`
- `test:browser:install` (first-time Playwright browser download; no sudo)
- `test:browser` (browser tests, Chromium only)
- `bench` (benchmark harness; reports only)
- `lint:package`
- `lint:types`
- `size` (size report; reports only)
- `check:pack` (publish-contents gate; part of `check`)
- `check`
- `check:ci`
- `prepublishOnly`

Current export map:

- `.`
- `./core`
- `./dom`
- `./islands`
- `./package.json`

## Testing Strategy

### Unit tests

Use `vitest` for:

- reactive graph behavior
- batching semantics
- memo invalidation
- cleanup/disposal behavior
- DOM binding logic
- list reconciliation
- conditional and list region disposal behavior
- island runtime logic
- equality no-op writes
- memo equality deduplication through diamond graphs
- `untrack()` subscription suppression
- circular update detection
- effect and memo error behavior
- nested owner disposal and cleanup ordering
- leak-oriented lifecycle tests once the DOM/islands tool surface is ready, covering repeated create/update/dispose cycles for bindings, `enhance`, `mount`, anchored `when`/`each`, and islands scans

### Browser tests

Use Vitest Browser Mode for a few high-value smoke tests:

- `load` strategy cancellation and cleanup
- retry-after-failure hydration behavior
- dynamic import island loading
- `IntersectionObserver` strategy
- `matchMedia` strategy
- DOM enhancement in a real browser environment
- default islands error reporting and custom `onError` override behavior
- browser-level memory leak checks when the runtime surface is complete enough to test realistic lifecycles; these should stress all supported cleanup paths rather than only happy-path rendering

## Benchmarking Strategy

After the core graph is stable, add a small benchmark harness that measures:

- single-signal fan-out into many effects
- diamond memo graphs
- nested batch behavior
- keyed list reconciliation against common append, remove, and reorder cases

### Package tests

Before publish, always run:

- build
- unit tests
- browser smoke tests
- `publint`
- `attw --pack .`

## Package Quality Gates

### `publint`

Use `publint` to validate:

- `exports`
- `types`
- `files`
- published package structure

### `attw`

Use `@arethetypeswrong/cli` to validate:

- ESM type resolution
- subpath export typings
- consumer-facing package type correctness

### Why manual exports first

`tsdown` can auto-generate package exports, but its docs label that feature experimental.

Recommendation:

- write `exports` manually in v1
- validate them with `publint` and `attw`
- only revisit auto-generation after the package layout stabilizes

## Publishing Strategy

v1 publishes **manually from a local machine** with `npm publish`. There is no
CI/CD pipeline: GitHub Actions, trusted publishing, and automated provenance are
explicitly out of scope for now and are not part of this plan.

Recommended release path:

1. Run `npm run check:ci` locally and confirm it is green.
2. Verify the published contents (see "Publish only what is needed" below).
3. `npm version <patch|minor|major>` to bump and tag.
4. `npm publish` from the local machine (use public access on first publish).

Because this is a single-package repo, do not add Changesets on day one.

Use:

- `npm version` for releases in v1
- conventional release notes in Git tags / GitHub releases (written by hand, not generated by a workflow)

Add Changesets only if `domjuggler` later becomes a multi-package workspace.

### Publish only what is needed

The published tarball must contain only the built output, never source,
examples, configs, or tests.

- `package.json` `files` is restricted to `dist` (the export map points only at
  `./dist/*`), so source, `examples/`, `tests/`, and tooling configs are
  excluded by default.
- Before publishing, verify the actual tarball contents with
  `npm publish --dry-run` (or `npm pack` + inspect), and keep `publint` and
  `attw` green so `exports`, `types`, and `files` stay correct.
- Treat any unexpected file in the dry-run output as a release blocker.

## Milestones

## Milestone 0: Scaffolding

Create:

- `package.json`
- `tsconfig.json`
- `tsdown.config.ts`
- `vitest.config.ts`
- repo directories
- README skeleton

Status:

- scaffolded and locally verified

Definition of done:

- `npm run build` produces `dist/`
- subpath exports resolve locally
- local quality gates pass

## Milestone 1: Reactive Core

Implement:

- dependency tracking graph
- signals
- effects
- memos
- batching
- owners and cleanups
- `Object.is` equality guards
- synchronous outer-batch flushing

Status:

- implemented as the initial real core runtime
- backed by `src/internal/graph.ts` and `src/internal/owner.ts`
- verified with focused unit tests for tracking, memo caching, diamond equality deduplication, batching, `untrack`, disposal, and error behavior
- further hardening may still happen as DOM bindings start exercising the graph from browser-facing code

Definition of done:

- initial tests cover signal dependency tracking, nested effects, memo caching, diamond dependencies, memo equality deduplication, equality no-ops, `untrack`, circular-update failure, effect and memo error behavior, disposal, and batched writes

## Milestone 2: DOM Bindings

Implement:

- `enhance`
- text/attr/prop/class/style bindings
- event helpers
- `when`
- keyed `each`
- anchored DOM updates

Status:

- complete
- `enhance` creates a disposable scope; `mount` clears existing children before setup and owns the container contents
- `text`, `attr`, `prop`, `classList`, and `style` subscribe through effects for accessor values, return cleanup functions, and keep static values as one-shot writes
- `on` auto-registers event-listener cleanup with owner scopes while still returning cleanup for standalone use
- `when` is an anchored conditional operator: paired comment anchors, a controlling effect that re-renders only on a boolean flip, and an owner-scoped branch disposed on swap
- `each` is an anchored keyed list operator: per-row owner scopes, start/end synchronisation plus a keyed map for the middle (no LIS), DOM moves for reused keys, forward-order creation for new keys, and disposal for removed keys
- shared anchored-region helpers live in `src/dom/region.ts`; both operators register owner-linked anchor removal and return a region cleanup
- covered by `tests/browser/regions.browser.test.ts` (branch swaps, fallback, `options.before`, owner-linked disposal, and keyed append/prepend/remove/reverse/shuffle/replace/clear with node-identity and per-row cleanup checks)

Definition of done:

- existing HTML can be enhanced without rerendering full roots, `mount` has owned-root behavior distinct from `enhance`, object-map `classList` preserves unrelated classes, and removed conditional/list regions reliably dispose child owners and cleanups — all met

While implementing this milestone, record short notes — in commit messages, PR descriptions, or this plan — whenever a DOM helper or its tests rely on a specific Milestone 1 reactive contract clause. These notes feed the post-Milestone 2 reactive contract review described below.

## Post-Milestone 2 Reactive Contract Review

This is a planning checkpoint, not a build phase. It sits between Milestone 2 and Milestone 3 so the Milestone 1 reactive contract can be re-examined once a real DOM layer has been built on top of the graph.

Motivation:

- the Milestone 1 contract was drafted by closely modeling SolidJS semantics
- domjuggler's actual goals are enhancement-first behavior, small islands on static HTML, and many small entry points sharing state through ESM imports
- those goals may not require the full Solid-grade correctness machinery
- this review is the deliberate moment to find out, with Milestone 2 as the evidence base

How to run the review:

For each clause listed below, gather two pieces of evidence from the completed Milestone 2 work and answer the questions in order:

1. did Milestone 2 actually rely on this clause? cite a specific DOM helper, a specific test, or a specific user-facing behavior that depends on it
2. would removing it degrade realistic domjuggler usage? "realistic" means enhancement scripts and small islands, not arbitrary deep reactive graphs

Each clause receives one of three outcomes:

- keep, with rationale recorded in this plan
- drop, with the plan, code, and tests updated in the same change
- defer to v2, with a tracking note describing what would force a revisit

Clauses up for review:

- `check` state and the diamond dedup propagation cascade
- memo equality collapse so equal recomputation does not wake downstream effects
- memo throws → stay dirty and recompute on the next read
- error collection across the flush queue (drain-then-rethrow vs. throw-on-first)
- separate owner finalizer list ordered before child disposal and user cleanups
- update-depth limit (likely stays — cheap and protective, listed for completeness)
- function-valued signal setter convention (small, but check whether it pulls its weight)

Deliverables:

- a "kept / dropped / deferred" verdict for each clause, recorded in this plan
- code, tests, and docs updated to match the kept-clauses set in the same change
- the plan's reactive contract sections rewritten so they describe the actual v1 behavior rather than the inherited Solid-style starting point

### Review outcome (May 31, 2026)

The review is complete. The decisive evidence is that the Milestone 2 DOM layer
uses **no memos at all** — `when()` and `each()` are built on plain effects plus
`untrack()`, and `grep` confirms `memo` appears nowhere in `src/dom/` or the
browser tests, only in the core unit tests. So the memo-correctness clauses are
not exercised by M2. Despite that, the verdict is **keep all seven clauses**,
because the memo clauses exist to make the committed public `memo` primitive
correct, not to serve the current DOM helpers. Dropping them would mean either
cutting `memo` (not on the table for v1) or shipping a `memo` that double-computes
in diamond graphs — trading tested correctness for marginal bytes while the size
targets remain advisory and currently met.

Per-clause verdicts:

- **`check` state + diamond dedup cascade** — KEEP. Not used by M2 (no DOM
  memos), but it is the mechanism that makes the public `memo` primitive correct
  for memo-to-memo diamonds. The shared-state-across-entry-points goal will
  produce memo chains even though the DOM layer does not. Already implemented
  (`markMemoCheck` / `markMemoSubscribersCheck` / `hasSourceChanged` in
  `graph.ts`) and tested; cheap to retain.
- **memo equality collapse** — KEEP. Same rationale: `recomputeMemo` only bumps
  `version` when `Object.is` reports a change, so an equal recompute does not wake
  downstream subscribers. Tied to the `memo` primitive, not to M2.
- **memo throws → stay dirty, retry on next read** — KEEP. A few lines in
  `recomputeMemo`'s catch (set `dirty`, rethrow). Small, sensible, no DOM reliance.
- **error collection across the flush queue (drain-then-rethrow)** — KEEP. For
  enhancement scripts, throw-on-first would leave queued effects unrun and the DOM
  partially updated; draining then rethrowing the first error is the more robust
  fit for the enhancement-first use case. Modest complexity in `flushEffects`.
- **owner finalizer list ordered before children and user cleanups** — KEEP.
  Strongest case: directly relied on by `each`/`when` so a removed row's DOM
  removal cleanup runs after its inner bindings detach (`disposeOwner` runs
  finalizers → children → cleanups in `owner.ts`).
- **update-depth limit** — KEEP. Cheap, protective safety circuit (`maxUpdateDepth`
  in `flushEffects`); never part of the public API.
- **function-valued signal setter convention** — KEEP. The updater form
  (`setCount((value) => value + 1)`) is used throughout the docs and examples and
  is standard. Storing a function value still requires the `set(() => fn)`
  workaround; that ambiguity is accepted for v1.

No clause was dropped or deferred, so no code or test changes were required by the
review. The reactive contract sections above (`core`, internal graph design,
ownership, effect lifecycle, error policy) now stand as the confirmed v1 baseline
rather than an inherited Solid-style draft.

What this section is not:

- it is not a milestone and has no shipping deliverable beyond plan and code consistency
- it is not committed to cutting anything; "keep all clauses" is a valid outcome with rationale
- it is not a refactor for size alone; bytes are an input but not the goal

## Milestone 3: Islands Runtime

Implement:

- runtime scanning
- strategy dispatch
- dynamic module loading
- safe props parsing
- cleanup registration
- error reporting policy

Status:

- runtime complete: scanning, strategy dispatch, dynamic module loading, safe props parsing, cleanup registration, and the error reporting policy are all implemented
- cancel/dispose/retry guards exist, and the `onError` path now routes every scheduled background failure (rejected `resolve`, thrown/rejected `init`, throwing `getName`/`getProps`/`getStrategy`/`getMediaQuery`, and stale async init cleanup throws) while direct `hydrate()` still rejects to its caller without invoking `onError`
- browser coverage added for the `onError` paths, the retry/disposal-robustness paths, and the `idle`, `visible`, and `media` strategies (`tests/browser/islands.browser.test.ts`); full `check:ci` green

Definition of done (met):

- multiple islands can initialize independently on one static page, dispose/retry/error-reporting behavior is covered by tests, and `visible` plus `media` strategies have browser coverage

## Milestone 4: Examples and Shared State

Implement:

- `examples/enhance-basic` with reactive bindings attached to existing HTML
- `examples/islands-basic` with static HTML and island activation attributes
- `examples/multi-entry-shared-state` with two separate entry points importing one shared signal module
- docs that are simple enough to learn from and structured enough to generate reference documentation later:
  - `docs/README.md` as the docs home and learning path
  - `docs/getting-started.md` as the first user tutorial
  - `docs/core.md` as the core reactivity guide
  - `docs/dom.md` as the DOM helper guide
  - `docs/api.md` as the public API snapshot
  - `docs/recipes.md` as task-oriented examples
  - `docs/lifecycle-and-cleanup.md` as the practical cleanup and memory-leak prevention guide
  - `docs/architecture.md` as the package-boundary and design-rule guide
  - `docs/islands.md` as the island runtime guide
  - `docs/technical-tutorial.md` as the short technical reading path
  - `docs/technical-deep-dive.md` as the deeper implementation walkthrough

Status:

- the examples are now runnable, not README-only: each has a real `index.html` plus entry modules under `examples/`, served by a dev-only Vite config (`examples/vite.config.ts`) wired through `npm run examples:dev` (and `npm run examples:build` for headless resolution checks)
- the three originally-planned examples are joined by four more, for seven total:
  - `enhance-basic` — enhances existing server-rendered HTML (`enhance`, `text`, `on`)
  - `mount-basic` — reads seed data from the HTML and mounts a client-built component (`mount`)
  - `dynamic-list` — `when()` conditional plus keyed `each()` list, with `classList` and per-row `onCleanup` disposal
  - `reactive-bindings` — `attr`, `prop`, `classList`, `style`, driven by a `memo`
  - `async-data` — fetch with loading/error/loaded states via `when()` and `prop`
  - `islands-basic` — `createIslandRuntime` activating a `load` island and a `visible` island (separate lazy-loaded module) with a static resolver map and `onError`
  - `multi-entry-shared-state` — two independent `<script type="module">` entry points importing one shared `signal` module
- `examples/vite.config.ts` aliases the public package specifiers (`domjuggler`, `domjuggler/core`, `domjuggler/dom`, `domjuggler/islands`) to the library source, so the examples run with live reload and exercise the real public API surface; `vite` is a dev-only dependency and the published package is unaffected
- example sources are type-checked: `examples/tsconfig.json` (aliasing the package specifiers to source) plus `npm run typecheck:examples`, wired into `check`; `examples/vite.config.ts` is excluded to avoid a `@types/node` dependency
- example READMEs link to the live files, include run instructions, and the islands README bootstrap matches the real resolver/`onError` shape
- `examples/dist` is gitignored and excluded from Biome; the example sources pass `biome check`
- initial split docs are in place, but they must keep evolving with each public behavior change

Definition of done:

- all examples run, and the shared-state example reflects updates across entry points — met (`npm run examples:dev`; `examples:build` transforms 55 modules and emits 8 HTML pages)
- docs are organized by reader intent, avoid stale planned-vs-real claims, include cleanup guidance for every lifecycle API, cover all current public APIs with examples, and can serve as source material for generated docs or a documentation site

## Milestone 5: Hardening

Implement:

- **Development-only DX guards (conditional).** Optionally add duplicate-init
  guards and clearer runtime warnings. Candidates, in rough priority order:
  - warn when `enhance()` or a binding (`text`/`attr`/`prop`/`classList`/`style`/`on`)
    targets an element that does not exist. This is the highest-value guard:
    because domjuggler has no SSR of its own, the server markup and the client's
    structural expectations can drift, and today that failure is **silent** (a
    missing-element binding just no-ops behind an `if (!el) return` guard). A
    dev-only warning converts that silent drift into a loud signal.
  - warn when a `visible` island has zero size (it may never activate).
  - warn when the same element is initialized twice.

  Hard constraint: these must run **only in development and add zero cost — and
  zero bytes — to production usage**. Because the library is shipped as plain ESM with
  no required bundler and no current dev/prod build split, this needs a viable
  mechanism first (e.g. a separate dev build/entry, or a build-time `__DEV__`
  flag that is stripped from the production output). If no clean, low-complexity
  mechanism exists, **drop this item for v1** rather than shipping warning code
  into the production bundle.
- **Package / release validation.**
  - Verify the published package contains only what is needed (built `dist`
    only) via `npm publish --dry-run` / `npm pack`, with `publint` and `attw`
    kept green. See "Publish only what is needed" under Publishing Strategy.
  - Add a **size-reporting script** (`npm run size`) that prints the gzipped and
    raw size of each published entry. It reports only and is never a gate; see
    "Size and Performance Targets".
- **Test-coverage expansion.**
  - cross-browser browser test coverage across Chromium, Firefox, and
    WebKit/Safari for DOM bindings, regions, and islands activation strategies
  - memory leak testing for all ready lifecycle surfaces, including repeated
    binding cleanup, enhancement disposal, mount replacement, anchored region
    removal, island cancellation, retry, destroy, and stale async cleanup
  - browser smoke tests
- **Benchmark coverage** (see Benchmarking Strategy).

Out of scope for now: any CI/CD pipeline, GitHub Actions, or automated/trusted
publishing. Publishing is manual and local (see Publishing Strategy).

Status:

- complete, bar the deliberately deferred dev guards:
  - **size-reporting script** — `npm run size` (`scripts/size.mjs`) measures each
    published entry's transitive import closure from the real built `dist/`,
    reporting per-file gzipped and raw totals. It reports only and never gates;
    `check:ci` is unchanged. The build is minified (see "Build output policy"),
    and the closure walk handles minified output correctly. Current gzipped
    sizes: core ≈ 1.83 KB and islands ≈ 1.44 KB (both under their advisory
    targets), dom ≈ 3.52 KB (just over the 3 KB advisory target), root
    ≈ 5.03 KB. Over-target entries are acceptable since size is a goal, not a
    gate.
  - **publish-contents verification** — `npm run check:pack`
    (`scripts/check-pack.mjs`) runs `npm pack --dry-run --json` and fails if any
    file outside `dist/` (plus the package metadata npm always includes) would be
    published, or if a required entry point is missing. Unlike the size script,
    this one gates and is wired into `check`.
  - **leak-focused tests** — `tests/unit/leaks.test.ts` (core graph/owner
    accounting) and `tests/browser/leaks.browser.test.ts` (bindings, `enhance`,
    `mount` replacement, anchored `when`/`each` regions, and island
    start/destroy, load cancellation, mid-load stale cleanup, and retry). These
    are deterministic accounting checks rather than GC probes: a leaked
    subscription surfaces as a node that keeps running after disposal, and
    unbalanced teardown surfaces as a mismatched cleanup count. Each group
    includes a control assertion so the checks cannot pass by simply not
    reacting.
  - **cross-browser matrix** — `vitest.config.ts` reads `DOMJUGGLER_BROWSERS`
    (comma-separated). `npm test` sets all three, so it runs the full unit +
    Chromium/Firefox/WebKit suite; `check` and `test:browser` default to Chromium
    so the gate stays green on a machine with only Chromium installed. Verified
    green on all three engines (278 tests). Browsers are installed once via
    `npm run test:browser:install`; some Linux systems additionally need
    `sudo npx playwright install-deps` if a browser fails to launch.
  - **benchmark harness** — `npm run bench` (`bench/`, via `vitest bench`, no new
    dependency) covers signal fan-out, simple and layered memo diamonds, and
    batched vs. unbatched writes (core, Node), plus keyed `each` reconciliation
    for append/prepend/reverse/shuffle (browser). Reports only; never a gate. It
    confirms the plan's perf claims (e.g. batched writes ≈ 35× faster than
    unbatched; fan-out scales roughly linearly).
- the Chromium gate `check:ci` (build, lint, typecheck, typecheck:examples,
  unit + Chromium browser tests, publint, attw, check:pack) is green at 112
  tests; the full cross-browser suite (`npm test`) is 278 tests across Chromium,
  Firefox, and WebKit.

### Development-only DX guards — deferred for v1

The dev-only DX guards (warn on a missing `enhance`/binding target, a zero-size
`visible` island, or a double-init) are **deferred for v1**, which this milestone
explicitly permits ("If no clean, low-complexity mechanism exists, drop this item
for v1 rather than shipping warning code into the production bundle").

The hard constraint is zero production cost — zero bytes and zero runtime — for
the warnings. domjuggler ships plain ESM whose primary audience loads it in the
browser with no bundler, and no mechanism satisfies that constraint for that
audience:

- a build-time `__DEV__` flag stripped from the published output leaves the
  published code with no warnings at all, so no consumer (dev or prod) ever sees
  them;
- a dual build plus a `development` export condition only helps bundler users
  (Vite/webpack); the no-bundler audience — the users most exposed to silent
  server/client markup drift — still gets nothing, in exchange for real
  build/export/validation complexity and doubled output;
- a runtime `process.env.NODE_ENV` / `typeof process` guard both ships bytes to
  production and, in a no-bundler browser where `process` is undefined, runs the
  warning path in production.

So none ship. The residual markup-drift risk is addressed by documentation
instead — the Milestone 6 `enhance`-vs-`mount` SSR boundary guidance, so authors
choose deliberately per region. Revisit only if domjuggler later grows a
first-class dev build aimed at bundler users.

Definition of done (met / deferred):

- release candidate package passes build, tests, `publint`, and `attw`, and a
  `--dry-run` confirms the tarball contains only the built `dist` — met, and now
  enforced on every `check` by `check:pack`
- the size of each published entry is known and reported by a size script (small
  size is a goal, not a gate) — met (`npm run size`)
- leak-focused tests or documented manual leak-check procedures cover every public lifecycle path that exists by release-candidate time — met (`tests/unit/leaks.test.ts`, `tests/browser/leaks.browser.test.ts`)
- the development-only DX guards are either shipped behind a dev-only mechanism with zero production cost, or deliberately deferred with a note here — deferred, with the rationale recorded above

## Milestone 6: Release Documentation Polish

A lightweight documentation pass that sits between Milestone 5 and the first
publish. It does not touch the runtime; it makes the docs release-ready.

Implement:

- **Document the `enhance` vs `mount` SSR boundary explicitly.** Because
  domjuggler brings no SSR of its own (the host produces the HTML), the docs
  should frame the choice in terms of its consequences, not just a decision rule:
  - `enhance()` keeps server-rendered content in the initial HTML (good for SEO,
    progressive enhancement, no-JS, and avoiding layout shift) but couples the
    client to that markup's structure — a renamed/restructured element silently
    breaks a binding.
  - `mount()` decouples client from server markup but renders client-only, so
    that region has **no** server-rendered content (not crawlable, invisible
    without JS, possible layout shift).
  - Note the upside this model buys: no VDOM hydration-mismatch bug class, since
    `enhance()` reads and binds rather than reconciling a client render.
  - Land this in `docs/dom.md`, cross-linked from `docs/architecture.md` and
    `docs/islands.md`.
- **Final pre-publish docs review** against the shipped public API and the
  published `dist`: README accurate for the npm listing, no stale planned-vs-real
  claims, examples and API snapshot match the released surface.

Status:

- not started

Definition of done:

- the `enhance`-vs-`mount` SSR/SEO/no-JS trade is documented with named
  consequences, not just a decision rule
- docs are reviewed against the final public API before the first publish

## Risks and Mitigations

### Risk: `tsdown` beta rough edges

Mitigation:

- keep config minimal
- avoid experimental auto-exports
- keep public entry structure simple
- keep fallback migration path to Rollup/Vite documented

### Risk: reactive internals become too clever

Mitigation:

- keep `core` very small
- prefer explicit owner/disposal mechanics over hidden magic
- test graph behavior aggressively

### Risk: DOM utilities grow into a framework

Mitigation:

- optimize for existing HTML first
- avoid component abstractions in v1
- avoid template DSLs until the runtime proves itself

### Risk: islands API becomes tied to one host

Mitigation:

- keep DOM contract generic
- use data attributes or user-defined selectors
- keep path resolution and server markup outside the package

### Risk: server and client markup drift (no SSR of its own)

Because domjuggler does not render HTML, the server markup and the client's
structural expectations live in two places and can drift. With `enhance()` this
fails **silently** — a binding whose target element no longer exists simply
no-ops behind an `if (!el) return` guard — rather than as a loud error.

Mitigation:

- the enhancement-first model removes the VDOM hydration-mismatch bug class
  entirely (`enhance()` reads and binds; it never reconciles a client render
  against the server tree), so the only residual issue is structural drift
- a development-only warning when `enhance()` or a binding targets a missing
  element was considered (the Milestone 5 dev guards) but is **deferred for v1**:
  no zero-production-cost mechanism reaches the no-bundler audience (see the
  Milestone 5 "Development-only DX guards — deferred for v1" note)
- so documentation carries this mitigation instead: document the
  `enhance`-vs-`mount` SSR/SEO/no-JS trade so authors choose deliberately per
  island (Milestone 6)

## Immediate Next Steps

Milestones 1–5 are complete: the reactive core, the DOM bindings (anchored
`when()` and keyed `each()`), the Post-Milestone 2 Reactive Contract Review
(keep-all verdict), the islands runtime (including the `onError` path and
`visible`/`media` browser coverage), the seven runnable examples, and the
hardening pass (size report, publish-contents gate, leak-focused tests, opt-in
cross-browser matrix, and benchmark harness; dev guards deferred for v1). The
next working session should proceed in this order:

1. ~~Build the Milestone 4 examples~~ and ~~begin Milestone 5 hardening~~. Done — seven runnable examples via `npm run examples:dev`, plus `npm run size`, `npm run check:pack`, leak-focused tests, the `npm test` cross-browser matrix, and `npm run bench`.
2. Milestone 6 release documentation polish: document the `enhance`-vs-`mount` SSR/SEO/no-JS trade in `docs/dom.md` (cross-linked from `docs/architecture.md` and `docs/islands.md`), and do a final pre-publish docs review against the shipped public API and the published `dist`.
3. Publish manually with `npm publish` once Milestone 6 is green. No CI/publish pipeline.

Reactive contract evidence gathered while building the DOM region layer:

- `when()` relies on synchronous outer-batch flushing so a branch swap is visible immediately after the triggering setter returns (see the swap/toggle browser tests).
- `each()` relies on `untrack()` so per-row render and key extraction do not subscribe the controlling effect, and on owner-tree disposal so removing a row disposes its scope's effects and cleanups.
- Both rely on child-owner disposal ordering (`disposeOwner` running finalizers, then children, then cleanups) so a disposed row's DOM removal cleanup runs after its inner bindings detach.
- Neither operator needed memo equality collapse or the `check` diamond cascade directly; the boolean-flip guard in `when()` is hand-rolled rather than memo-backed, which is a data point for the "function-valued setter convention" and "memo equality" clauses under review.

## Next Session Checklist

Use this checklist when resuming work:

- preserve the Milestone 1 graph and owner semantics, the Milestone 2 anchored-region behavior, and the Milestone 3 islands lifecycle/error contract, unless a failing test or documented plan update justifies changing them
- the Post-Milestone 2 Reactive Contract Review is complete (keep-all verdict recorded above); treat the reactive contract sections as the confirmed v1 baseline
- the islands runtime is complete: the `onError` path routes scheduled background failures while direct `hydrate()` rejects to its caller, and `visible`/`media` strategies have browser coverage
- Milestone 5 hardening is complete: `npm run size` (reports), `npm run check:pack` (publish-contents gate, part of `check`), leak-focused tests (`tests/unit/leaks.test.ts`, `tests/browser/leaks.browser.test.ts`), a cross-browser matrix (`npm test` runs Chromium + Firefox + WebKit; `check` stays on Chromium), and a benchmark harness (`npm run bench`); dev-only DX guards are deferred for v1. The next priority is Milestone 6 release documentation polish, then a manual publish — no CI/publish pipeline

## Practical Build Order

The implementation order from this point should be:

1. ~~add working examples and polish docs into a learnable/reference-ready set (Milestone 4)~~ — done (seven runnable examples)
2. ~~harden every lifecycle surface with leak-focused and benchmark coverage, add a size-reporting script, and verify publish contents (Milestone 5)~~ — done (dev guards deferred for v1)
3. polish docs for release: the `enhance`-vs-`mount` SSR boundary guidance and a final pre-publish docs review (Milestone 6)
4. publish manually with `npm publish` once Milestone 6 is green (no CI/CD)

The Post-Milestone 2 Reactive Contract Review checkpoint is complete (keep-all
verdict, recorded above), and Milestone 3 (islands runtime, including the
`onError` path) is complete.

That keeps us moving toward a publishable package instead of drifting into a large design-only prototype.

## Stop Point

This is a good stop point for now because:

- the repo shape is now decided
- the package tooling is chosen
- the public entry points are established
- the remaining work is documentation polish (Milestone 6), not implementation or architecture

The Post-Milestone 2 Reactive Contract Review is complete: anchored `when()` and keyed `each()` exercised the core graph's owner disposal, untracking, and synchronous flush guarantees, and the review concluded with a keep-all verdict (recorded above). Milestone 3 (islands runtime) is also complete, including the `onError` reporting path and `visible`/`media` browser coverage. Milestone 4 (seven runnable examples) and Milestone 5 (hardening — size report, publish-contents gate, leak-focused tests, opt-in cross-browser matrix, and benchmark harness; dev guards deferred for v1) are also complete, so when work resumes, the Milestone 6 release documentation polish is the next implementation priority, then a manual publish.

## Research Notes

Current recommendation is based on these official sources:

- tsdown introduction: https://tsdown.dev/guide/getting-started and https://main.tsdown.dev/guide/
- tsdown entry points, targets, unbundle mode, and package validation: https://tsdown.dev/options/entry , https://tsdown.dev/options/target , https://tsdown.dev/options/unbundle , https://tsdown.dev/options/lint
- Vite library mode guidance: https://vite.dev/guide/build
- tsup maintenance warning: https://github.com/egoist/tsup
- publint docs: https://publint.dev/docs/
- Are the Types Wrong project: https://github.com/arethetypeswrong/arethetypeswrong.github.io and CLI package usage on npm
- npm package publishing docs: https://docs.npmjs.com/cli/v11/configuring-npm/package-json , https://docs.npmjs.com/creating-and-publishing-scoped-public-packages
- TypeScript `isolatedDeclarations`: https://www.typescriptlang.org/tsconfig/isolatedDeclarations.html
- Vitest Browser Mode: https://vitest.dev/guide/browser/
