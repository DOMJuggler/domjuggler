# Architecture

`domjuggler` is split into three public layers:

- `core` for reactive primitives
- `dom` for DOM-first enhancement utilities
- `islands` for host-agnostic island bootstrapping

The main architectural rule is that `core` knows nothing about the DOM, and `islands` stays generic enough for any static-site generator, server, or other host to adopt.

For the learning path, start with [Docs Home](./README.md).
For practical cleanup and memory-leak prevention guidance, read
[Lifecycle and Cleanup](./lifecycle-and-cleanup.md).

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
- `domjuggler/standalone` — the no-bundler single-file artifact; the same public
  surface as `domjuggler`, not a separate API layer

Internal modules stay private. In particular, island scanning, prop parsing,
scheduling helpers, owner internals, and graph internals are not public API.

### One instance per page

The reactive graph is module-singleton state, so load exactly one copy of
domjuggler per page. Do not mix the standalone build with the chunked build,
or two different CDN specifiers — signals created by one copy will not drive
effects created by the other. See the single-specifier note in
[Browser without a bundler](./browser-without-bundler.md#1-cdn-esmsh).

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

## Lifecycle State Rules

User callbacks can dispose or re-enter the runtime. Code that invokes setup,
render, binding accessor, cleanup, island option, resolver, or island
initialization callbacks, or makes a DOM call that runs a custom element's
callbacks (a region inserting or moving nodes), must therefore re-check its
owner, region, or generation before committing later work.

Island hydration records its pending generation before `getName` or `resolve`
can run on the next microtask. Same-element re-entry observes and reuses that
task. Token checks after asynchronous resolution and synchronous `init` prevent
a disposed generation from committing, while allowing a replacement generation
to proceed without waiting for stale work.

Cleanup handles may outlive the owner or DOM generation they controlled. The
implementation keeps long-lived closures behind small mutable state shells,
builds those closures in module-scope factories, and clears the same shell on
both explicit and owner-driven disposal. This is an internal memory-quality
invariant, verified in source tests and — because a minifier that inlined those
factories would restore the retention while every source test still passed —
against the built bundles as well.

Both checks run on Node/V8, so that is the scope of the verification. Closure
environments are an engine implementation detail, and other engines are free to
allocate them differently; the cross-browser matrix covers behavior, not
reachability. Public behavior is expressed in terms of idempotent teardown and
stopped work rather than garbage-collection timing.

## Internal Invariants

The rules the implementation relies on. Changing any of them is an
architectural decision, not a refactor.

Some of these rules cover a memo whose own code writes a signal, disposes its
owner, or reads the memo from its cleanups, and a reader that catches a memo's
error. For those cases they describe best-effort behavior, not a promise:
memos are meant to be pure (see [Core Reactivity](./core.md#memofn)), so what
such a memo's readers see is not guaranteed.

- **Module-singleton state** (`activeComputation` and `activeOwner` in
  `execution-context.ts`; `batchDepth`, `executionDepth`, `effectQueue`, and
  `nextEffectId` in `graph.ts`) — hence one domjuggler per page.
- **`clearOwner` (re-run) does not run finalizers; `disposeOwner` (permanent)
  does.** Permanent disposal runs finalizers, recursively disposes child
  owners, then runs user cleanups — so a memo child is finalized before an
  enclosing cleanup can read its cache.
- **A memo's teardown never starts it again.** Its previous run's cleanups run
  before it recomputes, and an untracked read of the memo from them gets that
  run's value, as after disposal. A computation that reads it from there, or a
  dependency check that reaches it (a memo that depends on it, read from those
  cleanups), throws `Circular reactive update detected.`: both need the value
  those cleanups are clearing the way for. Serving them the old value would
  leave them stale.
- **Teardown is LIFO, best-effort, first-error-wins**, using an explicit caught
  flag so a thrown `undefined` is never swallowed. It stays LIFO when a cleanup
  disposes an enclosing owner mid-teardown: an owner leaves its parent only
  after its own teardown, so the enclosing owner finishes it first.
- **Dependencies are dynamic** — dropped and re-collected on every run.
- **Two-colour propagation** (`dirty` for direct subscribers, `check`
  downstream) plus per-source version snapshots gives glitch-free diamonds with
  minimal recompute. A memo bumps its version only when its output changes.
  A run keeps the version from its first read of each source, so reading a
  memo again after the run's own write cannot hide that write from the check
  it queued. Recovering from an error is a change: after a computation or
  dependency check throws, the next successful computation bumps the version
  even when it returns the value from before the error, since a reader may
  have caught it.
- **A dependency check repeats while it writes.** Validating a `check` node
  recomputes its stale memo sources in read order, and a memo body or cleanup
  may write a signal that a source validated earlier depends on. The node
  becomes clean only after a pass that wrote nothing. Memos that keep writing
  each other's inputs never get there: they fail after 1,000 passes with
  `Reactive update depth exceeded.` That code can also write a source of a
  memo being checked and then read it, directly or through a memo that depends
  on it, which recomputes it mid-check. The check then validates the sources
  of that new run in a new pass, counted toward the same 1,000, so sources it
  dropped cannot make it compute again and hand its readers a value they never
  subscribed to. An error from a dropped source still reaches the read that
  ran the check. A result that is still clean survives it; if a later write
  invalidated it first, the next read computes the memo again, which can
  replace state the nested run created, and its readers follow the new result.
  If the nested run itself failed and that code caught the error, the check
  computes the memo again, as any read of a failed memo does.
- **Flush happens only at `batchDepth === 0 && executionDepth === 0`** —
  synchronous outside computations, queued and deduplicated inside them. A
  top-level memo read raises `executionDepth` for its whole dependency check,
  then flushes once: effects queued by a memo that writes a signal during the
  check never run in the middle of it. Event handlers are not auto-batched.
- **Pending effects run in creation order**, by an id assigned before an
  effect's first run. The queue stays a plain array while effects arrive in
  that order and becomes a min-heap after the first out-of-order arrival, so
  the common flush keeps O(1) steps. An effect is always older than anything
  its runs create, so a region's controlling effect runs before the bindings in
  its branches and rows and can dispose them first. Subscription order cannot
  provide this: each rerun re-tracks its sources and moves the computation
  behind subscribers that did not rerun.
- **The runaway guard is a work budget, not a cycle detector.** Every queued
  effect carries the length of the chain of effect runs that queued it: 1 for a
  write made outside a flush, otherwise one more than the effect whose run made
  the write. An effect past 1,000 runs in a flush is cut off once runs × depth
  exceeds 1,000,000, so at depth d it gets max(1,000, 1,000,000 ÷ d) runs —
  never fewer than the flat 1,000-run limit this replaced. Runs alone would
  mistake a shallow fan-in for a loop, because creation order reruns an older
  reader once per younger writer; depth alone would mistake a long cascade for
  one. An effect that a cycle reruns once per lap gains a level on every run
  and is stopped after 1,000 runs; one rerun many times per lap is stopped
  later, and the product bounds the work either way. The price is false
  positives on updates that are deep and wide at once: a fan-in at the end of a
  chain of about 1,000 effect runs still gets only 1,000 runs. Telling that
  apart from a cycle would mean tracking which run queued which.
- **A failing effect never cuts a flush short.** Whether it throws or the
  runaway guard stops it, it is disposed (DOM bindings aside, next bullet) and
  the rest of the queue still runs. Marking stops at a memo that is already
  marked, so an effect dropped behind such a memo would not hear about later
  writes.
- **A DOM binding survives an error after its first run.** When its accessor
  or write throws, its effect keeps its subscriptions instead of being
  disposed, and the error still propagates; a first-run error or the runaway
  guard still disposes it. Work the failed run created is cleared, and the
  binding is left `dirty`: a failed run may have recorded newer source versions
  than the element shows, so its next run, including one that run queued, is a
  full rerun rather than a dependency check. A memo whose computation or
  dependency check threw is left `errored`: it recomputes on its next read and,
  unlike `dirty`, still marks its subscribers on the next write that reaches
  it, which is how a surviving binding hears that the data recovered. Inputs
  the failed run never reached may not wake it: a full rerun tracks only what
  it read before the throw, and a memo that a failed dependency check skipped
  stays marked, so marking stops there. The failing computation stays
  subscribed to the values it failed on, so a write that fixes graph data
  always reaches the binding; a failure caused by state outside the graph is
  retried only on a write that still reaches it.
- **A circular write finishes marking before it throws.** A write that reaches
  a running memo commits, marks every other subscriber, and only then throws
  `Circular reactive update detected.`, so catching the error leaves no other
  subscriber stale. The running memo itself is not marked: if its own
  computation catches the error, it caches a value computed from the input it
  read before the write.
- **DOM calls that can run custom element callbacks are untracked and
  ownerless**, like an `on()` handler: binding writes, inserting, moving, and
  removing region nodes, and `mount()` clearing its container. A write's own
  reads never become dependencies, and a scope that an element starts in such a
  callback belongs to the element, never to the binding, region, or effect
  whose rerun would dispose it.
- **Root callbacks are untracked**, so a read inside `root()`, or an
  `enhance()`/`mount()` setup, never subscribes the effect or memo that created
  the root; that computation's rerun would dispose and rebuild the root.
- **Region branch and row scopes parent to the region owner, not to the
  controlling effect**, so they survive effect re-runs.
- **`each()` renders once per key.** Identity is the key; per-row reactivity
  comes from signals, not from re-running `render`. Reconciliation moves only
  rows outside a longest increasing subsequence of their old positions, and
  makes every move after every new row has rendered, so a render failure leaves
  the committed rows where they were.
- **Island async work is token-guarded.** Stale results are discarded and
  disposed; scheduled failures go to `onError`, direct `hydrate()` rejects.

## Trusted Types and HTML Sinks

domjuggler's internals use no HTML sink and no script sink: `text()` writes
`textContent`, `when()`/`each()` insert real nodes between comment anchors,
and the islands runtime delegates module loading to the caller-provided
`resolve` function without injecting scripts. There is no HTML-string
assignment anywhere, no `eval` or `new Function`, and no `<script>` injection.
A repo-wide source guard (`npm run check:sinks`) enforces this.

A site can therefore enable the Trusted Types CSP
(`require-trusted-types-for 'script'`) and domjuggler keeps working: the
library never assigns raw strings to a TT-covered DOM injection sink on its
own. Two boundaries to keep in mind:

- If an island resolver uses dynamic `import()`, that module load is governed
  by CSP `script-src`, not Trusted Types.
- The guarantee covers what the library does on its own. `attr()` and `prop()`
  are fully generic and write whatever you bind, and `text()` on a `<script>`
  element writes its script text. Bind a raw string to a TT-covered sink that
  way and enforcement throws from inside the binding write — that is the
  policy failing closed, not a domjuggler bug. Trusted Types covers script
  URLs, such as a `<script>` element's `src` (`TrustedScriptURL`), but not URL
  attributes in general, such as a link's `href`, so untrusted URLs still need
  validation. See [SECURITY.md](../SECURITY.md) for the caller-side rules.

## Testing Shape

The repo keeps separate unit and browser projects:

- unit tests cover the reactive graph and public exports
- browser tests cover DOM bindings, anchored `when()`/`each()` regions, cleanup
  ownership, mount/enhance behavior, and the islands runtime lifecycle

`npm run check` is the single gate: it builds the package and all Vite examples,
syncs the standalone demo, browser-smokes the built examples in Chromium under
the Trusted Types CSP (including a path-prefix deployment pass), verifies that
already-run cleanup handles no longer retain what they tore down — against the
built bundles, where a minifier could undo it (`check:retention`) — and
enforces per-entry gzip size budgets (`check:size`), lints, runs the HTML-sink
source guard (`check:sinks`), validates Markdown links/anchors (`check:links`),
type-checks opted-in doc snippets (`check:snippets`),
typechecks the library, example sources, and Node-side tooling scripts
(`typecheck:scripts`), runs the full Chromium + Firefox + WebKit test matrix,
reruns the browser suite on all three engines against the built standalone and
split output, where a bundler or minifier change could alter behavior the
source tests cannot see (`test:dist`), validates package/type exports, and
verifies publish contents. GitHub Actions runs this same gate on pushes and pull
requests, and `prepublishOnly` runs it before publishing.
