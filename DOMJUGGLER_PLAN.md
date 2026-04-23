# domjuggler Plan

## Goal

Build `domjuggler` as a tiny, TypeScript-only, browser-first library for:

- fine-grained reactivity
- DOM-first progressive enhancement
- many small client entry points
- future islands architecture in static sites

It should feel closer to Solid's reactive model than to a VDOM framework, but stay smaller, more direct, and more HTML-first.

## Current Status

This document now reflects the actual early implementation state of the repository.

What already exists in the repo:

- `package.json` with ESM-only package metadata, manual `exports`, and npm-oriented scripts
- project `.npmrc` with `min-release-age=4`
- `tsconfig.json` and `tsconfig.build.json` with strict TypeScript settings
- `tsdown.config.ts` with multi-entry ESM library output targeting the browser
- `vitest.config.ts` with separate unit and browser projects
- `biome.json` with unified formatting and linting rules
- public source entry points under `src/core`, `src/dom`, and `src/islands`
- starter docs under `docs/`
- starter examples under `examples/`
- lightweight unit and browser coverage for exports, basic cleanup scoping, and islands lifecycle smoke cases
- generated `dist/` output verified against the manual export map

Important state note:

- the repo was re-verified locally on April 23, 2026 with `npm run build`, `npm run typecheck`, `npm run test`, `npm run test:browser`, `npm run lint:package`, and `npm run lint:types`
- `npm run lint` currently fails on a small Biome formatting issue in `src/islands/runtime.ts`, so the docs should not currently describe the full check suite as green
- most runtime modules are intentionally placeholders or thin starter implementations
- the main missing work is the actual fine-grained reactive graph and the DOM runtime built on top of it
- `enhance` now establishes a disposable root cleanup scope, and the islands runtime now has basic cancel/retry guards, but neither change alters the fact that the core reactivity is still the main unfinished layer

### Review update: April 23, 2026

The latest code review produced these concrete planning notes:

- the package surface and build/publish setup are in good shape, and the build, tests, `publint`, and `attw` checks are still healthy
- the current `root()` and `effect()` scaffolds do not yet provide real owner-linked disposal, so effect-owned cleanup is not actually owned by a surrounding root yet
- scheduled island hydration still needs an `onError` or equivalent catch path so background failures do not escape as unhandled promise rejections
- `prop()` needs a more practical DOM-facing type shape before the reactive DOM layer is expanded
- README and plan-adjacent status notes need to stay aligned with the actual check results and current milestone state
- the stabilization items above are small enough to be folded into the first Milestone 1 implementation PR rather than treated as a separate phase
- the graph design notes are a target, not a docs-first gate; code and focused tests should be allowed to refine the final internal shape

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

- include Harold-specific helpers
- include Handlebars integration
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
- publishing: `npm publish` via npm trusted publishing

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
      when.ts
      each.ts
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
    browser/
      smoke.browser.test.ts
  examples/
    enhance-basic/
    islands-basic/
    multi-entry-shared-state/
  docs/
    architecture.md
    api.md
    islands.md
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

The current scaffold is intentionally incomplete in these ways:

- `signal`, `memo`, `effect`, `batch`, and `root` are not yet backed by a real dependency graph
- DOM helpers still mostly perform one-shot updates instead of reactive subscriptions, even though `enhance` now creates a disposable scope
- islands runtime now covers basic scheduling cancellation, explicit disposal, and retry-after-failure behavior, but it still needs clearer error handling and broader integration tests
- internal files such as `graph.ts` and `owner.ts` are placeholders

This is acceptable for the current stopping point because the repository now has the right publish-oriented shape, while the actual runtime behavior is still clearly marked as the next milestone.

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
- memo recomputation must collapse diamond dependencies so each memo recomputes at most once per flush
- circular reactive updates are user error; the runtime should guard direct re-entrant execution and fail loudly
- function-valued signals use the Solid-style setter convention: `setValue(() => nextFn)`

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
- nested `root()` calls are allowed and become child owners of the current owner unless there is no active owner
- an inner root's returned dispose function may tear it down early; later parent disposal must treat that subtree as already disposed

### Effect lifecycle

Keep the current public shape of `effect(fn)` returning a dispose function, and make its runtime semantics explicit:

- `effect(fn)` runs immediately once when created
- before each rerun, the runtime unsubscribes previous dependencies and runs the previous execution's cleanups
- batching coalesces reruns, but does not defer cleanup beyond the moment an effect actually reruns
- `onCleanup()` remains the primary per-run cleanup hook
- the returned dispose function unsubscribes the effect from the graph, disposes owned children, and runs the latest cleanups
- `untrack()` temporarily suppresses dependency collection without changing owner context

Re-entrancy and execution context notes:

- use a global active-computation / owner stack for dependency collection and owner context
- use a per-node `running` flag for direct re-entrant execution and cycle detection
- keep those responsibilities separate so nested effects and nested owners remain easy to reason about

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
- `when(condition, render, fallback?)`
- `each(list, key, render)`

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

Treat these as distinct concepts even if the early implementation shares internals:

- `enhance(root, setup)` preserves existing server-rendered DOM and attaches behavior to it
- `mount(root, setup)` is reserved for roots that the client runtime owns
- `mount` should clear existing container children synchronously before `setup` runs
- `enhance` must never clear or replace a container implicitly; it only mutates nodes the setup targets directly
- both APIs still create a disposable root scope and should share ownership internals where possible

### DOM update strategy

When the reactive DOM layer is implemented:

- `text`, `attr`, `prop`, `classList`, and `style` should wrap dynamic accessors in effects
- `when` should use paired comment anchors to own a precise DOM region for branch swaps
- `each` should use the same anchored region model plus keyed reconciliation with DOM moves where possible
- conditionals and lists should update within an existing enhancement scope rather than returning inert arrays
- static values should remain one-shot writes and avoid effect allocation
- dynamic list and conditional regions should dispose child owners when DOM leaves the anchored region

Initial `each` reconciliation strategy:

- use a small keyed algorithm built around forward/backward head-tail matching plus a keyed lookup fallback
- prefer correctness and common-case linear performance over a more complex LIS-based move minimization pass
- arbitrary reorders should still be correct, even if the first implementation performs more DOM moves than an LIS-based reconciler
- revisit LIS only if benchmarks show reorder-heavy workloads justify the extra bytes and complexity

## `islands`

This layer must stay host-agnostic so Harold or any other static-site tool can consume it.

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

Runtime option addition planned before Milestone 3 implementation:

```ts
onError?: (error: unknown, element: Element, name: string) => void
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
- direct `hydrate()` calls may reject on failure
- scheduled background hydration should flow through `onError`, defaulting to `console.error`
- `onError` should receive the thrown value, host element, and resolved island name when available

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

Use these as scope guardrails for v1, not as hard release blockers until the build is fully verified:

- `core` should aim to stay under roughly `2 KB` gzipped
- `dom` should aim to stay under roughly `3 KB` gzipped
- `islands` should aim to stay under roughly `2 KB` gzipped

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
- `lint`
- `lint:fix`
- `typecheck`
- `test`
- `test:watch`
- `test:browser`
- `lint:package`
- `lint:types`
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
- `untrack()` subscription suppression
- circular update detection
- nested owner disposal and cleanup ordering

### Browser tests

Use Vitest Browser Mode for a few high-value smoke tests:

- `load` strategy cancellation and cleanup
- retry-after-failure hydration behavior
- dynamic import island loading
- `IntersectionObserver` strategy
- `matchMedia` strategy
- DOM enhancement in a real browser environment
- default islands error reporting and custom `onError` override behavior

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

For a public npm package in 2026, prefer npm trusted publishing over long-lived tokens.

Recommended release path:

1. Run CI on tags.
2. Build and test the package.
3. Publish from GitHub Actions with npm trusted publishing.
4. Let npm generate provenance automatically.

For first publish of a scoped public package, use public access.

Because this is a single-package repo, do not add Changesets on day one.

Use:

- `npm version` for releases in v1
- conventional release notes in Git tags/GitHub releases

Add Changesets only if `domjuggler` later becomes a multi-package workspace.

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

- started structurally
- not implemented behaviorally
- current cleanup scaffolding is useful, but it still does not provide real owner-linked effect disposal

Definition of done:

- tests cover signal dependency tracking, nested effects, memo caching, diamond dependencies, equality no-ops, `untrack`, circular-update failure, disposal, and batched writes

## Milestone 2: DOM Bindings

Implement:

- `enhance`
- text/attr/prop/class/style bindings
- event helpers
- `when`
- keyed `each`
- anchored DOM updates

Status:

- API surface scaffolded
- `enhance` now creates a disposable scope, but bindings are still one-shot rather than reactive

Definition of done:

- existing HTML can be enhanced without rerendering full roots, `mount` has a documented owned-root behavior distinct from `enhance`, and removed conditional/list regions reliably dispose child owners and cleanups

## Milestone 3: Islands Runtime

Implement:

- runtime scanning
- strategy dispatch
- dynamic module loading
- safe props parsing
- cleanup registration
- error reporting policy

Status:

- initial runtime scaffolded
- basic cancel/dispose/retry guards now exist, but scheduled background failures still need an `onError` path and broader strategy-driven browser tests still need work

Definition of done:

- multiple islands can initialize independently on one static page, dispose/retry behavior is covered by tests, and `visible` plus `media` strategies have browser coverage

## Milestone 4: Examples and Shared State

Implement:

- `examples/enhance-basic` with reactive bindings attached to existing HTML
- `examples/islands-basic` with static HTML and island activation attributes
- `examples/multi-entry-shared-state` with two separate entry points importing one shared signal module

Status:

- not started

Definition of done:

- all three examples run, and the shared-state example reflects updates across entry points

## Milestone 5: Hardening

Implement:

- duplicate-init guards
- clearer runtime warnings
- package validation scripts
- browser smoke tests
- benchmark coverage

Status:

- partially started through Biome, browser smoke coverage, and local package-quality verification

Definition of done:

- release candidate package passes build, tests, `publint`, and `attw`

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

## Immediate Next Steps

The next working session should focus on turning the scaffold into a real runtime, in this order:

1. Start Milestone 1 directly, folding the small stabilization items into the opening work: fix the Biome formatting drift, update stale status wording in docs, and add an `onError` or equivalent catch path for scheduled island hydration.
2. Keep the graph and owner design notes lightweight: lock only the invariants that the implementation immediately needs, then validate or adjust them through code and focused tests.
3. Implement `src/internal/owner.ts` and `src/internal/graph.ts` as the real runtime foundation.
4. Rebuild `signal`, `memo`, `effect`, `batch`, `root`, and `untrack` on top of those internals, with owner-linked disposal as a first-class requirement.
5. Decide and encode the execution model while writing the graph: global active-computation / owner stack for tracking context, and per-node `running` guards for direct re-entrancy.
6. Add focused unit coverage for dependency tracking, equality no-ops, nested effects, cleanup order, `untrack`, diamond dependencies, batched writes, and root-owned effect disposal.
7. Rewrite DOM helpers to subscribe to signals, fix the `prop()` type shape for real DOM elements, separate `mount()` semantics from `enhance()`, and move `when()` / `each()` toward anchored updates.
8. Expand islands strategy coverage after the core and DOM layers are no longer placeholders.

## Next Session Checklist

Use this checklist when resuming work:

- fold the outstanding Biome formatting issue, stale status wording, and scheduled-hydration error handling into the opening Milestone 1 work
- lock down only the concrete `SignalNode` / `MemoNode` / `EffectNode` shape and node state transitions that the first implementation actually needs
- implement dependency tracking internals in `src/internal/graph.ts`
- implement owner and cleanup handling in `src/internal/owner.ts`
- rebuild `signal.ts`, `memo.ts`, `effect.ts`, `batch.ts`, `root.ts`, and `untrack.ts` on top of those internals
- use a global active-computation / owner stack for tracking context and a per-node `running` flag for direct re-entrancy
- add unit tests for dependency tracking, nested effects, cleanup order, equality no-ops, `untrack`, circular-update failure, diamond dependencies, batching, and owner-linked effect disposal
- only after that, rework `text`, `attr`, `prop`, `classList`, and `style` to react to accessors
- widen `prop()` typing so real DOM elements like `HTMLInputElement` are accepted naturally
- implement paired-comment anchored DOM behavior for `when` and keyed `each`
- add tests that branch swaps and list removals dispose anchored child owners correctly
- define the islands runtime error hook before expanding strategy-specific behavior

## Practical Build Order

The implementation order from this point should be:

1. lock down graph and owner design
2. implement real `core`
3. add focused core tests
4. implement reactive `dom`
5. add working examples
6. harden `islands`
7. add publish workflow

That keeps us moving toward a publishable package instead of drifting into a large design-only prototype.

## Stop Point

This is a good stop point for now because:

- the repo shape is now decided
- the package tooling is chosen
- the public entry points are established
- the remaining work is implementation-heavy rather than architecture-heavy

When work resumes, the reactive core should be the very next priority. Everything else depends on getting that layer right first.

## Research Notes

Current recommendation is based on these official sources:

- tsdown introduction: https://tsdown.dev/guide/getting-started and https://main.tsdown.dev/guide/
- tsdown entry points, targets, unbundle mode, and package validation: https://tsdown.dev/options/entry , https://tsdown.dev/options/target , https://tsdown.dev/options/unbundle , https://tsdown.dev/options/lint
- Vite library mode guidance: https://vite.dev/guide/build
- tsup maintenance warning: https://github.com/egoist/tsup
- publint docs: https://publint.dev/docs/
- Are the Types Wrong project: https://github.com/arethetypeswrong/arethetypeswrong.github.io and CLI package usage on npm
- npm package publishing and trusted publishing docs: https://docs.npmjs.com/cli/v11/configuring-npm/package-json , https://docs.npmjs.com/creating-and-publishing-scoped-public-packages , https://docs.npmjs.com/trusted-publishers/
- TypeScript `isolatedDeclarations`: https://www.typescriptlang.org/tsconfig/isolatedDeclarations.html
- Vitest Browser Mode: https://vitest.dev/guide/browser/
