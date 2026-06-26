# Code Tour — Investigating the Internals, Step by Step

A step-by-step plan for reading the `domjuggler` source until you understand
*how it actually works* — the reactive graph, the owner tree, the DOM bridge,
anchored regions, and the islands runtime — not just how to call the API.

## Who this is for, and how it differs from the other docs

- [Getting Started](./getting-started.md) and the task guides teach you to *use*
  the library.
- [Technical Reading Path](./technical-tutorial.md) gives a bare file order.
- [Technical Deep Dive](./technical-deep-dive.md) is a *reference* walkthrough —
  good to keep open beside this one.
- **This document is a curriculum.** Each phase is a self-contained study unit
  with the same loop: **Read → Trace → Experiment → Verify.** You read a file,
  follow one concrete call path through it, run a small experiment that you
  *predict the outcome of first*, then open the test that locks the behaviour in.

Work the phases in order. They go **foundation-first (inside-out)**: the engine
at the bottom, the public API at the top. Each phase only depends on the ones
before it. Budget ~30–60 min per phase; the graph (Phase 2) and regions
(Phase 6) are the dense ones — give them more.

The `src/` tree is about 2,600 lines including JSDoc and types (roughly 1,600 of
actual logic) — small enough that you can genuinely read all of it.

---

## Set up your feedback loop first

You will learn far more by running code than by reading it. Before Phase 1,
get a tight edit-run loop working.

```bash
npm install
npm run test:browser:install   # one-time: Playwright browsers for DOM/island work
npm run build                  # sanity check the toolchain
```

**Your REPL is a scratch unit test.** The `core` layer is DOM-free and runs in
Node, so the fastest way to poke at the engine is a throwaway test you keep in
watch mode:

```bash
# leave this running in one terminal
npm run test:watch
```

```ts
// tests/unit/scratch.test.ts   (git-ignore it or delete before committing)
import { describe, it } from 'vitest';
import { signal, memo, effect, batch } from '../../src/core/index.js';

describe('scratch', () => {
  it.only('poke', () => {
    const [n, setN] = signal(0);
    effect(() => console.log('effect sees', n()));
    setN(1);
    setN(2);
  });
});
```

Note the `.js` extensions on `../../src/...` imports — the source uses
ESM-with-`.js`-specifiers (Vitest/tsdown resolve them to the `.ts` files). Use
`it.only` so watch mode runs just your scratch case.

For the DOM, regions, and islands layers (Phases 4–7) you need a real browser:

```bash
npm run test:browser           # run the browser project (Chromium)
npm run examples:dev           # the 7 live examples — great for hands-on poking
```

And to *see* the performance shape of what you learn in Phase 2:

```bash
npm run bench                  # signal fan-out, memo diamonds, batching
```

---

## The one diagram: the dependency stack

Everything hangs off two internal modules. Keep this mental picture:

```
                 PUBLIC API SURFACE
   ┌───────────┐   ┌───────────┐   ┌──────────────┐
   │   core/   │   │   dom/    │   │   islands/   │     src/index.ts
   │ signal    │   │ enhance   │   │ createIsland │     re-exports all three
   │ memo      │   │ mount     │   │  Runtime     │
   │ effect    │   │ text/attr │   └──────┬───────┘
   │ batch     │   │ on        │          │
   │ root      │   │ when/each │          │
   │ onCleanup │   └────┬──────┘          │
   │ untrack   │        │                 │
   └────┬──────┘        │                 │
        │               │                 │
        ▼               ▼                 ▼
   ┌──────────────────────────────────────────────┐
   │                 src/internal/                 │
   │  graph.ts   ← the reactive engine (Phase 2)   │
   │  owner.ts   ← the cleanup/ownership tree (P1)  │
   │  scheduler.ts  error-sink.ts  utils.ts         │
   └──────────────────────────────────────────────┘
```

Two rules this layout enforces (worth confirming as you read):

1. **`core` never imports from `dom` or `islands`.** The engine knows nothing
   about the DOM. (`grep -r "dom/" src/core` returns nothing.)
2. **The graph and the owner tree are module singletons** — `activeComputation`,
   `batchDepth`, `currentOwner`, the effect queue. That is *why* the docs insist
   on **one copy of domjuggler per page**: two copies have two graphs, and a
   signal from one cannot drive an effect from the other. You will see exactly
   which module-level `let`s create that constraint in Phases 1–2.

---

## Phase 0 — Orientation: the public surface (30 min)

**Read:** [package.json](../package.json) (`exports` field) ·
[src/index.ts](../src/index.ts) · the three barrels
[src/core/index.ts](../src/core/index.ts),
[src/dom/index.ts](../src/dom/index.ts),
[src/islands/index.ts](../src/islands/index.ts) ·
[Architecture](./architecture.md).

**Read for:** the boundary between *public* and *internal*. Notice that
`src/internal/*` is exported by **no** barrel — scanning, prop parsing,
scheduling, graph, and owner internals are deliberately private. The public
surface is curated by hand (no `export *`).

**Key questions to answer:**
- The `exports` map has six keys — `.`, `./core`, `./dom`, `./islands`,
  `./standalone`, and `./package.json`. Which **four** are the public *API
  layers*, and which source file backs each? (`./package.json` is a utility key;
  `./standalone` is the next question.)
- What is `./standalone` and why does it map to a *different* built file but the
  *same* types?
- `src/index.ts` adds zero runtime logic. What is its only job?

*Where it's answered:* the `exports` field in [package.json](../package.json) and
[src/index.ts](../src/index.ts) directly; written out in
[Architecture → Package Boundaries](./architecture.md#package-boundaries) and
[Technical Deep Dive §2](./technical-deep-dive.md). The two build configs explain
the standalone split: [tsdown.config.ts](../tsdown.config.ts) (code-split, for
bundlers) vs [tsdown.standalone.config.ts](../tsdown.standalone.config.ts) (one
self-contained file, `dts: false` so it reuses the main `dist/index.d.ts`).

**Experiment:** open [tests/unit/exports.test.ts](../tests/unit/exports.test.ts)
— it asserts the exact public surface. This is your "what counts as public" map.

**Verify:** `npm run test:unit` → the `exports` test passes. You now know the
shape of everything the rest of the tour explains.

---

## Phase 1 — Ownership & cleanup: the spine

> The single most important file in the codebase. Effects, memos, regions,
> `enhance`, and islands *all* hang their teardown off this tree. Understand it
> first and everything else clicks.

**Read:** [src/internal/owner.ts](../src/internal/owner.ts) (161 lines — read
the whole thing).

**The data structure.** An `Owner` is just
`{ children, cleanups, finalizers, parent, disposed }`
([owner.ts:22](../src/internal/owner.ts#L22)). Owners form a tree via `parent`
and `children`. There is one module-level `currentOwner`
([owner.ts:30](../src/internal/owner.ts#L30)) — the "who owns work created right
now" pointer — swapped by `runWithOwner()`
([owner.ts:51](../src/internal/owner.ts#L51)).

**The two teardown verbs — this is the crux of the file:**

| | `clearOwner` ([L80](../src/internal/owner.ts#L80)) | `disposeOwner` ([L93](../src/internal/owner.ts#L93)) |
|---|---|---|
| Sets `disposed`? | **No** | **Yes** (+ detaches from parent) |
| Runs finalizers? | **No** | **Yes — first** |
| Runs children + cleanups? | Yes | Yes |
| Used for | an effect/memo **re-running** | permanent **disposal** |

A re-running effect must release this run's children and cleanups but **stay in
the graph**, so it calls `clearOwner`. A disposed effect must *also* leave the
dependency network, so `disposeOwner` runs **finalizers first**
([L105](../src/internal/owner.ts#L105)) — and the finalizer is exactly the
"unsubscribe me from my sources" callback that `createMemo`/`createEffect`
register (you'll see that in Phase 2).

**Two more invariants to confirm:**
- **LIFO teardown.** `runCleanupList` uses `pop()`
  ([L150](../src/internal/owner.ts#L150)) and `disposeChildren` walks **reverse**
  ([L133](../src/internal/owner.ts#L133)): resources release inner-to-outer.
- **First-error-wins, best-effort.** Every teardown step runs even if one
  throws; the *first* error is kept and rethrown at the end. The
  `NO_ERROR` symbol ([L7](../src/internal/owner.ts#L7)) — not a
  `!== undefined` check — exists so that a cleanup doing `throw undefined` still
  rethrows instead of being read as "no error." Remember this pattern; it
  recurs in `error-sink.ts`, `when`, `each`, and the islands runtime.

**Trace:** `createOwner(parent)` → it skips a disposed parent and pushes itself
into `parent.children`. Then `disposeOwner(parent)` → `disposeChildren` →
recursive `disposeOwner(child)`. Follow how a single dispose at the top cascades
through the whole subtree.

**Experiment** (scratch test): nest `root()` inside `root()`, register an
`onCleanup` in each, dispose the outer. Predict the print order *before* running.

```ts
import { root, onCleanup } from '../../src/core/index.js';
root((disposeOuter) => {
  onCleanup(() => console.log('outer cleanup'));
  root(() => onCleanup(() => console.log('inner cleanup')));
  disposeOuter();          // which line prints first?
});
```

**Verify:** [tests/unit/leaks.test.ts](../tests/unit/leaks.test.ts)
(`core lifecycle leak accounting`) asserts that disposal actually empties the
tree — proof the bookkeeping doesn't leak.

---

## Phase 2 — The reactive graph: the engine room

> The heart of the library. ~500 lines doing fine-grained, glitch-free,
> synchronous reactivity. Read it in six passes — don't try to swallow it whole.

**Read:** [src/internal/graph.ts](../src/internal/graph.ts).

### 2a — The data model

`SignalNode` / `MemoNode` / `EffectNode`
([graph.ts:16–42](../src/internal/graph.ts#L16)). Note:
- `state: 'clean' | 'check' | 'dirty' | 'running' | 'disposed'` — the node
  colour machine.
- `sources: Map<SourceNode, number>` on computations — each dependency stored
  **with a version snapshot**. This is how the graph later decides "did anything
  I read actually change?"
- `subscribers: Set<ComputationNode>` on sources — the reverse edges.
- The module singletons at [L46–50](../src/internal/graph.ts#L46):
  `activeComputation`, `batchDepth`, `executionDepth`, `flushing`,
  `effectQueue`. Every read/write/flush decision keys off these five.

### 2b — Read & track (the *pull* / subscribe side)

`readSignal` → `trackSource` ([L330](../src/internal/graph.ts#L330)). Tracking
adds the edge **both ways** (source remembers subscriber, subscriber remembers
source+version) and is skipped when there is no `activeComputation`. That is the
whole secret of "reads inside an effect subscribe; reads outside don't."

`readMemo` → `ensureMemo` ([L200](../src/internal/graph.ts#L200)): lazy. A memo
recomputes on *read*, and only if dirty (or `check` + a source really changed).

### 2c — Write & propagate (the *push* side)

`writeSignal` ([L164](../src/internal/graph.ts#L164)):
- `Object.is` equality cutoff ([L173](../src/internal/graph.ts#L173)) — setting
  the same value is a no-op, no propagation.
- bump `version`, then `markSubscribersDirty`, then `flushIfNeeded`.

**The two-colour scheme (the glitch-free trick).** A direct subscriber of the
changed signal goes **`dirty`** ([L357](../src/internal/graph.ts#L357) /
[L397](../src/internal/graph.ts#L397)). Everything *downstream of a memo* only
goes **`check`** ([L382](../src/internal/graph.ts#L382) /
[L406](../src/internal/graph.ts#L406)) — "a source *might* have changed, verify
before recomputing." This is what stops a diamond (A → B, A → C, B&C → D) from
recomputing D twice or with a stale input.

### 2d — Pull & recompute

`recomputeMemo` ([L221](../src/internal/graph.ts#L221)) and `runEffect`
([L253](../src/internal/graph.ts#L253)) share a shape:
1. `clearOwner` + `cleanupSources` — **drop last run's children and
   dependencies** ([L227–228](../src/internal/graph.ts#L227)). Dependencies are
   re-collected every run, so they're fully **dynamic** (an `if` that reads
   different signals each time subscribes to different things each time).
2. set `state = 'running'`, run the user fn under `runComputation` (which sets
   `activeComputation` and bumps `executionDepth`,
   [L313](../src/internal/graph.ts#L313)).
3. `hasSourceChanged` ([L299](../src/internal/graph.ts#L299)) is the `check`
   resolver: for each source, ensure upstream memos first, then compare stored
   version to current version. **A memo bumps its own version only when its
   output changes** (`Object.is` again, [L231](../src/internal/graph.ts#L231)) —
   so a memo that recomputes to the same value does **not** wake its
   subscribers. That equality cutoff is a real performance lever.

### 2e — Schedule & flush (the timing model)

- Effects don't run inline when marked; they're pushed onto `effectQueue` with a
  `queued` dedup flag (`enqueueEffect`, [L420](../src/internal/graph.ts#L420)).
- `flushIfNeeded` ([L429](../src/internal/graph.ts#L429)) flushes **only when
  `batchDepth === 0 && executionDepth === 0 && !flushing`.** Read that condition
  carefully — it is the entire update-timing model:
  - Outside any computation/batch → a signal write flushes its effects
    **synchronously, before the next line**.
  - Inside a running effect/memo (`executionDepth > 0`) → writes are **queued**
    and drained after the outermost run completes. (Event handlers are *not*
    auto-batched — wrap multi-write handlers in `batch()`.)
- `flushEffects` ([L435](../src/internal/graph.ts#L435)): drains FIFO, guards
  against infinite loops with `maxUpdateDepth = 1000`
  ([L44](../src/internal/graph.ts#L44)) → "Reactive update depth exceeded."
- Re-entrancy guards: a node found `'running'` throws "Circular reactive update
  detected." And `markEffectCheck` has a subtle case
  ([L414](../src/internal/graph.ts#L414)): an effect that writes a memo it
  depends on *while running* is rescheduled (`running → dirty`) instead of
  re-entered.

### 2f — Batch, untrack, and error handling

- `runBatch` ([L110](../src/internal/graph.ts#L110)): increments `batchDepth`,
  and on the **outermost** exit flushes — **even if the body threw**, so
  observers still see the writes that completed before the throw.
- `runUntracked` ([L148](../src/internal/graph.ts#L148)): nulls
  `activeComputation` so reads don't subscribe, *without* touching the owner.
- Flush errors are first-error-wins too: a throwing effect doesn't stop the
  queue draining ([L467–474](../src/internal/graph.ts#L467)).

**Experiments (predict first!):**

1. **Glitch-free diamond.** Build A → memo B, A → memo C, effect D reads B and
   C. Write A once. How many times does D run? (Once.)
2. **Equality cutoff.** `const even = memo(() => n() % 2 === 0)`; effect reads
   `even()`. Set `n` `0 → 2 → 4`. Does the effect re-run? (No — `even` stays
   `true`, its version never bumps.)
3. **Sync vs queued timing.** Outside an effect, `setN(1)` then read a value an
   effect wrote — already updated. Now do two writes *inside* an effect and
   observe they coalesce.
4. **Depth guard.** An effect that writes the signal it reads → watch the
   "Reactive update depth exceeded." guard fire.

**Verify:** [tests/unit/core-reactivity.test.ts](../tests/unit/core-reactivity.test.ts)
is ~500 lines and is essentially the executable spec for this phase — read it.
Then run `npm run bench` and connect each benchmark (fan-out, diamonds,
batching, [bench/core.bench.ts](../bench/core.bench.ts)) to the code path you
just learned.

---

## Phase 3 — Core public wrappers: the thin veneer

**Read:** [signal.ts](../src/core/signal.ts) · [memo.ts](../src/core/memo.ts) ·
[effect.ts](../src/core/effect.ts) · [batch.ts](../src/core/batch.ts) ·
[root.ts](../src/core/root.ts) · [cleanup.ts](../src/core/cleanup.ts) ·
[untrack.ts](../src/core/untrack.ts) · [types.ts](../src/core/types.ts).

These are deliberately tiny — each one is a documented one-liner over the graph
or owner internals you just read. The point of this phase is to confirm the
*mapping* and to read the JSDoc, which is the canonical behaviour contract.

**Worth pausing on:**
- `effect()` ([effect.ts](../src/core/effect.ts)) has **two overloads**: return
  a `Cleanup`, or rely on `onCleanup()`. In the engine, a returned function is
  registered via `addOwnerCleanup` ([graph.ts:280](../src/internal/graph.ts#L280)).
- `root()` ([root.ts](../src/core/root.ts)) disposes itself if setup throws —
  the only error path in the core wrappers.
- `memo` read-after-dispose semantics: a disposed memo keeps serving its last
  value, but throws if it was disposed *before it ever computed*
  ([graph.ts:185](../src/internal/graph.ts#L185)). Find the test for this.
- `types.ts` is the shared vocabulary (`Accessor`, `Setter`, `MaybeAccessor`,
  `Cleanup`) used by *every* layer above.

**Verify:** the `core reactivity` and `exports` unit tests already cover these;
no new test needed. You now fully understand the `core` module.

---

## Phase 4 — Reactivity meets the DOM: the bind bridge

> How a signal becomes a live `textContent`. The whole `dom` write layer funnels
> through one ~25-line helper.

**Read, in order:** [src/internal/utils.ts](../src/internal/utils.ts) →
[src/dom/bind.ts](../src/dom/bind.ts) → [text.ts](../src/dom/text.ts) →
[attr.ts](../src/dom/attr.ts) → [prop.ts](../src/dom/prop.ts) →
[class-list.ts](../src/dom/class-list.ts) → [style.ts](../src/dom/style.ts).

**The bridge is `bindValue`** ([bind.ts](../src/dom/bind.ts)). Two branches:
- **Static value** → one `untrack`ed write, return `noop`. No effect is
  allocated. This is why `text(node, 'hi')` costs nothing reactive.
- **Accessor** → an `effect` that reads the accessor (tracked) and then writes
  **inside `untrack`**. Ask yourself why the *write* is untracked: writing a DOM
  property can itself read signals, and those reads must **not** become
  dependencies of the binding. This untrack-the-write rule is load-bearing.

Every binding is then a 3-line call to `bindValue` with a different write
function. Two of them do extra work worth studying:
- `classList` and `style` are **controlled patchers**: they track the keys they
  set last time (`previousKeys`) and only remove *those*, so unrelated classes
  / inline styles already on the server-rendered element survive. This is the
  enhancement-first philosophy showing up at the binding level. Compare with
  `text`, which fully replaces children.
- `style` ([style.ts:74](../src/dom/style.ts#L74)) parses a CSS *string* by
  round-tripping it through a scratch element's `style.cssText` — a neat trick
  to avoid hand-parsing CSS.

**Key question:** which bindings return a *real* cleanup vs `noop`, and when
does the cleanup matter? (Only accessor bindings outside an owner scope — inside
`enhance`/`root` the effect is owner-disposed for you.)

**Verify:** [tests/browser/dom-bindings.browser.test.ts](../tests/browser/dom-bindings.browser.test.ts)
— run `npm run test:browser` and read the `DOM bindings` suite. Note the ARIA
edge case for `attr` (`false` removes the attribute).

---

## Phase 5 — Scopes over the DOM: `enhance`, `mount`, `on`

**Read:** [enhance.ts](../src/dom/enhance.ts) · [mount.ts](../src/dom/mount.ts)
· [on.ts](../src/dom/on.ts).

- `enhance()` is `root()` + your `setup` + a **combined, idempotent teardown**.
  The teardown runs your cleanup *then* `dispose`, using `runAll`
  ([enhance.ts:76](../src/dom/enhance.ts#L76)) so **dispose still runs even if
  your cleanup throws** — owned effects never leak through a teardown error. The
  `disposed` flag makes a second call a no-op.
- `mount()` is *literally* `root.replaceChildren()` then `enhance()`
  ([mount.ts:49](../src/dom/mount.ts#L49)). That one extra line **is** the SSR
  boundary: `enhance` preserves server markup; `mount` clears and owns the
  container. There is no virtual-DOM hydration-mismatch failure mode because no
  HTML is diffed.
- `on()` ([on.ts](../src/dom/on.ts)) adds the listener, calls
  `onCleanup(remove)`, **and** returns the cleanup — so it works both inside a
  scope (auto-removed) and standalone (you hold the cleanup). This dual contract
  is the pattern for "scope-aware but also usable bare."

**Trace (the enhancement call flow end to end):** `enhance(el, setup)` →
`root()` creates an owner → `setup` runs under that owner →
`on()`/`text()` register cleanups/effects on it → returned cleanup →
`runAll([cleanup, dispose])` → `disposeOwner` cascades. You've now connected
Phases 1, 2, 4, and 5.

**Verify:** [tests/browser/smoke.browser.test.ts](../tests/browser/smoke.browser.test.ts)
for the happy path, and the `binding lifecycle leaks` / `mount replacement
leaks` suites in
[tests/browser/leaks.browser.test.ts](../tests/browser/leaks.browser.test.ts)
for the teardown guarantees.

---

## Phase 6 — Anchored regions: the hard part

> `when` and `each` are the most intricate DOM code. They update a *slice* of the
> DOM between comment anchors without re-rendering the parent. Read the shared
> machinery first; it makes both operators short.

**Read, in order:** [src/dom/region.ts](../src/dom/region.ts) →
[when.ts](../src/dom/when.ts) → [each.ts](../src/dom/each.ts).

### The shared machinery (`region.ts`)

- `createAnchors` ([region.ts:70](../src/dom/region.ts#L70)) inserts a pair of
  comment nodes (`<!--when-->`/`<!--/when-->`). Content lives *between* them, so
  the operator owns a precise DOM range and never disturbs siblings.
- `toNodeArray` ([region.ts:42](../src/dom/region.ts#L42)) flattens a render
  result (node / fragment / array / nullish). It captures a fragment's children
  **before** insertion, because inserting a fragment empties it.
- **`captureRegionOwner` ([region.ts:140](../src/dom/region.ts#L140)) — the key
  insight of the whole phase.** Branch/row scopes are parented to the owner
  active *when the operator was created*, **not** to the controlling effect.
  Why? The controlling effect `clearOwner`s its children on every re-run. If
  rows were children of the effect, they'd be destroyed on every reconcile.
  Parenting them to the region owner lets them **survive effect re-runs** and
  tear down only when the surrounding scope disposes.
- `renderScope` ([region.ts:109](../src/dom/region.ts#L109)) ties it together:
  `runWithOwner(regionOwner, () => root(...))`, render **untracked**, register
  node removal as an `onCleanup` **before inserting** (so a mid-insert throw
  still detaches what made it in), then insert. Returns `{ dispose, nodes }`.

### `when` — conditional swap

The controlling `effect` ([when.ts:70](../src/dom/when.ts#L70)) reads
`condition` (tracked), then does everything else **untracked**. The flip guard
([when.ts:77](../src/dom/when.ts#L77)) — `if (rendered && visible === shown)
return` — means an upstream signal that changes without flipping the boolean
leaves the active branch's DOM and state **untouched**. The swap uses an
`ErrorSink` so a throwing *outgoing* cleanup surfaces *after* the incoming
branch renders, never aborting the swap.

### `each` — keyed list reconciliation

This is the densest function in the repo: `reconcile`
([each.ts:137](../src/dom/each.ts#L137)). Walk it slowly:

1. **Sync from the start** ([L158](../src/dom/each.ts#L158)) — reuse leading
   rows whose key is unchanged.
2. **Sync from the end** ([L170](../src/dom/each.ts#L170)) — same from the tail.
3. Then one of three cases:
   - **only new remain** ([L182](../src/dom/each.ts#L182)) → mount them.
   - **only old remain** ([L194](../src/dom/each.ts#L194)) → dispose them.
   - **mixed middle** ([L203](../src/dom/each.ts#L203)) → build a
     `key → newIndex` map, reuse matches, dispose the rest, create the
     unmatched in forward order, then **place right-to-left** carrying the
     reference node leftward (`refAfter`, [L117](../src/dom/each.ts#L117)).

Two design decisions to internalize: it uses **no longest-increasing-subsequence
pass** — correctness and linear common-case behaviour over minimal DOM moves
(reordered middles may move more than strictly necessary). And **`render` runs
once per key** — identity is the key, so per-row reactivity must come from
signals the row closes over, *not* from expecting `render` to re-run.

**Experiment:** in an example or browser scratch, build an `each` over a signal
array. (1) Reorder two items — confirm their nodes move, not re-render (log in
`render`). (2) Change a field *inside* a row via a per-row signal — confirm the
row updates without `render` re-running. Predict both first.

**Verify:** [tests/browser/regions.browser.test.ts](../tests/browser/regions.browser.test.ts)
(`when`, `each`, and `region teardown errors`) is the spec. The
`region lifecycle leaks` suite in `leaks.browser.test.ts` proves disposal is
clean. `npm run bench` includes
[bench/regions.browser.bench.ts](../bench/regions.browser.bench.ts).

---

## Phase 7 — Islands: host-agnostic lazy hydration

> Find marked elements in the DOM, defer their activation by a strategy, lazily
> `import()` their module, run `init`, and track cleanup — all without knowing
> which static-site generator produced the HTML.

**Read, in order:** [src/internal/scheduler.ts](../src/internal/scheduler.ts) →
[islands/scan.ts](../src/islands/scan.ts) →
[islands/props.ts](../src/islands/props.ts) →
[islands/strategies.ts](../src/islands/strategies.ts) →
[islands/types.ts](../src/islands/types.ts) →
[islands/runtime.ts](../src/islands/runtime.ts).

Start small:
- `scheduleTask` ([scheduler.ts:8](../src/internal/scheduler.ts#L8)) —
  `queueMicrotask` + a cancel flag. The cancellation primitive everything else
  builds on.
- `collectIslands` ([scan.ts](../src/islands/scan.ts)) — checks the root itself
  *and* descendants, dedups with a `Set`.
- `parseJsonAttribute` ([props.ts](../src/islands/props.ts)) — forgiving:
  returns the fallback on missing *or* malformed JSON.
- `scheduleHydration` ([strategies.ts](../src/islands/strategies.ts)) — four
  strategies, each returning a **cancel** function: `load` (microtask),
  `idle` (`requestIdleCallback` + `setTimeout` fallback), `visible`
  (`IntersectionObserver` + fallback), `media` (`matchMedia` + already-matches
  + change listener). Notice the consistent shape: schedule, return how to
  cancel.

**Then the state machine — `createIslandRuntime`
([runtime.ts:79](../src/islands/runtime.ts#L79)).** Five bookkeeping
collections ([runtime.ts:83–88](../src/islands/runtime.ts#L83)): `hydrated`,
`active` (cleanups), `pending` (in-flight promises), `scheduled` (cancels),
`tokens` (monotonic staleness guards). Study these flows:

- **The token guard** in `hydrate` ([runtime.ts:166](../src/islands/runtime.ts#L166)).
  Module loading is async; the element can be disposed/re-scheduled mid-load. So
  the function snapshots `currentToken` and re-checks `tokens.get(element) ===
  currentToken` **twice** — after `resolve` and after `init`
  ([L195](../src/islands/runtime.ts#L195), [L208](../src/islands/runtime.ts#L208))
  — discarding (and disposing) a stale result. The `finally`
  ([L220](../src/islands/runtime.ts#L220)) reclaims tokens so failed/no-op
  hydrations don't slowly retain detached elements.
- **The error policy.** Scheduled (`start`/`scan`) failures route to `onError`
  (default `console.error`); a **direct `hydrate()` call rejects to its caller**
  instead ([runtime.ts:277](../src/islands/runtime.ts#L277) vs the returned
  promise). `getStrategy`/`getMediaQuery` throwing is treated as a per-island
  background failure, not a scan-wide crash ([schedule, L284](../src/islands/runtime.ts#L284)).
- **`normalizeIslandInit`** ([runtime.ts:18](../src/islands/runtime.ts#L18))
  accepts `{ init }`, `{ default: fn }`, and `{ default: { init } }` — flexible
  module shapes without the runtime caring how they were authored.
- **`destroy`** ([runtime.ts:321](../src/islands/runtime.ts#L321)) disposes the
  *union* of every tracked element, best-effort.

**Security note worth reading in full:** the `resolve` doc
([types.ts:74](../src/islands/types.ts#L74)) — `data-island` is markup-controlled
input that becomes an `import()` specifier, so it must be validated or
allowlisted. This is the one place island markup can reach a dangerous sink.

**Verify:** [tests/browser/islands.browser.test.ts](../tests/browser/islands.browser.test.ts)
(795 lines — `onError`, all four strategies, retry/disposal robustness) and
[tests/unit/islands-token-leak.test.ts](../tests/unit/islands-token-leak.test.ts)
(proves the token-reclamation in that `finally` actually prevents retention).

---

## Phase 8 — Cross-cutting patterns: what makes it cohere

Now that you've seen every layer, pull back and study the three patterns that
appear *everywhere*. This is what turns "I read the files" into "I understand the
codebase."

**1. Best-effort, first-error-wins teardown.** Read
[src/internal/error-sink.ts](../src/internal/error-sink.ts) — `createErrorSink`
(`run`/`rethrow`) and `runAll`. Then notice the *same idea* reimplemented inline
in `owner.ts` (the hot path keeps its own variant for speed), and *consumed* in
`when`, `each`, `enhance`, and the islands runtime. The recurring `caught`
boolean / `NO_ERROR` sentinel (never a `!== undefined` check) is a deliberate
correctness choice so `throw undefined` is never swallowed. **Why it matters:**
teardown must always complete — half-torn-down state leaks memory and DOM — but
errors must still surface. This pattern is how the library gets both.

**2. No HTML sinks (security by construction).** Read the "Trusted Types and HTML
Sinks" section of [Architecture](./architecture.md#trusted-types-and-html-sinks)
and [SECURITY.md](../SECURITY.md), then look at the enforcement:
[scripts/check-no-html-sinks.mjs](../scripts/check-no-html-sinks.mjs) and its
test [tests/unit/check-no-html-sinks.test.ts](../tests/unit/check-no-html-sinks.test.ts).
Confirm the claim yourself: `text` writes `textContent`, regions insert real
nodes between comments, islands use plain `import()` — there is no banned sink
usage (`innerHTML`/`eval`/`<script>` & co.) in the **library source or the
teaching surfaces** (README, docs, examples, JSDoc). Run `npm run check:sinks`.
(The guard carries a small `DENYLIST` — `AGENTS.md`, the guard script and its own
fixtures, and the one allowlisted test helper — files that *deliberately* show
the banned forms; everything else is scanned.) The caller-owned exceptions are
`attr`/`prop` (you can still bind a string to a sink-like property — that's your
responsibility, not the library's).

**3. The build & gate.** Skim [tsdown.config.ts](../tsdown.config.ts) (chunked
multi-entry build) vs [tsdown.standalone.config.ts](../tsdown.standalone.config.ts)
(single-file no-bundler artifact), and [vitest.config.ts](../vitest.config.ts)
(separate `unit` + `browser` projects). Then read the `check` script in
[package.json](../package.json): it builds fresh, lints, runs the sink guard,
typechecks (lib + examples + scripts), runs the full Chromium/Firefox/WebKit
matrix, and validates the package with `publint` + `attw`. That single command
is the contract every change must satisfy.

---

## Phase 9 — Capstone: prove you understand it

Don't skip these. Explaining a flow end-to-end and making a change are what move
knowledge from short-term to durable.

1. **Trace a click, end to end.** From `on(button, 'click', () => setCount(...))`
   to the `textContent` updating: name every function the value passes through
   across `on` → `writeSignal` → `markSubscribersDirty` → `flushIfNeeded` →
   `flushEffects` → the `text` binding's effect → `bindValue`'s write. Write it
   out; check yourself against Phases 2, 4, 5.

2. **Trace a `visible` island, end to end.** From `runtime.start()` to `init`
   running: `scan` → `collectIslands` → `schedule` → `scheduleHydration`
   (`IntersectionObserver`) → intersection fires → `hydrate` → `resolve` →
   token check → `normalizeIslandInit` → `init` → cleanup stored in `active`.
   Where exactly could a token make the result get discarded?

3. **Add a binding — on a throwaway branch, to feel the seams.** This is a
   *learning exercise, not a contribution*: the public surface is curated on
   purpose ([Architecture](./architecture.md)), so don't actually grow it
   without an explicit API decision. Implement something like
   `toggleAttr(node, name, accessor)` (like `attr` but always boolean) following
   the `bindValue` pattern, wire it through [src/dom/index.ts](../src/dom/index.ts)
   and `src/index.ts`, mirror an existing browser test, and make `npm run check`
   pass. Doing so makes you touch export curation, the bind bridge, and the test
   shape at once — then throw the branch away.

4. **Predict-then-verify on a tricky test.** Pick three cases from
   `core-reactivity.test.ts` you find non-obvious (memo-disposed reads, the
   circular-update guard, batch-with-throw). Predict the assertion before
   reading it. Mispredictions are exactly where your model is still wrong — go
   back to the relevant Phase 2 sub-section.

---

## Appendix A — Internal invariants cheat sheet

The rules the code quietly relies on. If you remember nothing else, remember
these:

- **Module singletons** (`graph.ts`: `activeComputation`, `batchDepth`,
  `executionDepth`, `effectQueue`; `owner.ts`: `currentOwner`) → **one
  domjuggler per page**.
- **Finalizers run before user cleanups** on dispose, so graph nodes leave the
  network before any cleanup can trigger more reactive work. `clearOwner`
  (re-run) does **not** run finalizers; `disposeOwner` (permanent) does.
- **Teardown is LIFO and best-effort, first-error-wins**, with a `NO_ERROR`/
  `caught` sentinel so `throw undefined` is never swallowed.
- **Dependencies are dynamic** — re-collected (`cleanupSources` then re-track)
  on every computation run.
- **Two-colour propagation** (`dirty` for direct subscribers, `check`
  downstream) + **per-source version snapshots** = glitch-free diamonds with
  minimal recompute. A memo **only bumps its version when its output changes**.
- **Timing:** flush happens only at `batchDepth === 0 && executionDepth === 0`.
  Sync outside computations; queued+deduped inside them. Event handlers are not
  auto-batched.
- **Writes are untracked** inside DOM bindings (`bindValue`) so a write's own
  reads don't become dependencies.
- **Region branch/row scopes are parented to the region owner, not the
  controlling effect**, so they survive effect re-runs.
- **`each` renders once per key**; identity is the key; per-row reactivity comes
  from signals, not from re-running `render`.
- **Island async work is token-guarded**; stale results are discarded and
  disposed; scheduled failures → `onError`, direct `hydrate()` → reject.

## Appendix B — Pure reading order (no commentary)

```
src/index.ts                         (Phase 0)
src/{core,dom,islands}/index.ts      (Phase 0)
src/internal/owner.ts                (Phase 1)
src/internal/graph.ts                (Phase 2)
src/core/{signal,memo,effect,batch,root,cleanup,untrack,types}.ts   (Phase 3)
src/internal/utils.ts                (Phase 4)
src/dom/bind.ts                      (Phase 4)
src/dom/{text,attr,prop,class-list,style}.ts   (Phase 4)
src/dom/{enhance,mount,on}.ts        (Phase 5)
src/dom/region.ts                    (Phase 6)
src/dom/{when,each}.ts               (Phase 6)
src/internal/scheduler.ts            (Phase 7)
src/islands/{scan,props,strategies,types}.ts   (Phase 7)
src/islands/runtime.ts               (Phase 7)
src/internal/error-sink.ts           (Phase 8)
scripts/check-no-html-sinks.mjs      (Phase 8)
```

---

When you can do the Phase 9 capstones without looking, you understand
`domjuggler` better than most people understand libraries they ship to
production. For the matching prose reference, keep
[Technical Deep Dive](./technical-deep-dive.md) open; for the *why* behind the
design choices, [Architecture](./architecture.md).
