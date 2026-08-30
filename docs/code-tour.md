# Code Tour — Investigating the Internals, Step by Step

A guided read through the `domjuggler` source until you understand *how it
actually works* — the reactive graph, the owner tree, the DOM bridge, anchored
regions, and the islands runtime — not just how to call the API.

This is written as **one story told in nine phases**. Each phase states the
*problem* it solves before showing the code that solves it, then hands off to the
next. Read in order: every phase builds on the one before.

## Who this is for, and how it differs from the other docs

- [Getting Started](./getting-started.md) and the task guides teach you to *use*
  the library.
- [API Reference](./api.md) and public JSDoc define the exact public contracts;
  this tour explains how and why the implementation fulfills them.
- **This document is a maintainer curriculum.** Each phase runs the same loop: **Read →
  Trace → Experiment → Verify.** You read a file, follow one concrete call path,
  run a small experiment that you *predict the outcome of first*, then open the
  test that locks the behaviour in.

Work the phases in order. They go **foundation-first (inside-out)**: the engine
at the bottom, the public API at the top. Budget ~30–60 min per phase; the graph
(Phase 2) and regions (Phase 6) are the dense ones — give them more.

The `src/` tree is compact enough that you can genuinely read all of it.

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
npm run examples:dev           # the 8 live examples — great for hands-on poking
```

And to *see* the performance shape of what you learn in Phase 2:

```bash
npm run bench                  # signal fan-out, memo diamonds, batching
```

---

## The one diagram: the dependency stack

Everything hangs off a small internal spine. Keep this mental picture:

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
   ┌────────────────────────────────────────────────────────┐
   │  src/internal/                                         │
   │  graph.ts              reactive engine (Phase 2)       │
   │  owner.ts              cleanup/owner tree (Phase 1)    │
   │  execution-context.ts  shared ambient execution state  │
   │  scheduler.ts · error-sink.ts · utils.ts               │
   └────────────────────────────────────────────────────────┘
```

Two rules this layout enforces (worth confirming as you read):

1. **`core` never imports from `dom` or `islands`.** The engine knows nothing
   about the DOM. (`grep -r "dom/" src/core` returns nothing.)
2. **The execution context, graph state, and owner tree are module singletons**
   — `activeComputation`, `activeOwner`, `batchDepth`, and the effect queue.
   That is *why* the docs insist on **one copy of domjuggler per page**: two
   copies have two graphs, and a signal from one cannot drive an effect from the
   other. You will see exactly which module-level `let`s create that constraint
   in Phases 1–2.

---

## The through-line: one problem, nine chapters

domjuggler exists to answer a single question: **how do you keep the DOM in sync
with changing state — precisely, with no virtual DOM, and with nothing leaking?**
Every phase is one sub-problem of that question. Skim this table now; it is the
spine the rest of the document hangs on, and each phase refers back to it.

| Phase | The problem it solves |
|------:|------------------------|
| **0** | *What am I even looking at?* Find the seams and the public/private boundary. |
| **1** | Reactive code creates long-lived subscriptions and side effects. **How do you guarantee every one of them is torn down?** → the ownership tree. |
| **2** | When a value changes, **how does it find exactly the computations that depend on it, run each once, in the right order, with no stale reads?** → the reactive graph. |
| **3** | **What do the public names (`signal`, `effect`, …) actually map to?** → the thin veneer over Phases 1–2. |
| **4** | The engine knows nothing about the DOM. **How does a signal actually move text into a node?** → the bind bridge. |
| **5** | A page needs *somewhere* to attach behaviour and *one switch* to tear it all down. **How?** → `enhance`/`mount` scopes. |
| **6** | Bindings update existing nodes. **How do you add / remove / reorder nodes surgically — without re-rendering the parent or leaking the removed ones?** → anchored regions. |
| **7** | Big pages shouldn't hydrate everything at once. **How do you lazily activate marked elements, host-agnostically, without races?** → the islands runtime. |
| **8** | **What recurring patterns make all of the above robust?** → error handling, security-by-construction, the build gate. |
| **9** | **Can you trace it end to end and extend it?** → capstone. |

A one-line plot summary to carry with you: **Phase 1 builds the safety net,
Phase 2 builds the engine, Phases 4–6 wire that engine to the DOM, Phase 7 wraps
it for lazy delivery, and Phase 8 is the glue that keeps it all from falling
apart.**

---

## Phase 0 — Orientation: the public surface

**Where we are in the story.** Before reading any mechanism, you need the map:
what is public, what is private, and where the seams are. Get this and you will
always know which layer a given file belongs to.

**Read:** [package.json](../package.json) (`exports` field) ·
[src/index.ts](../src/index.ts) · the three barrels
[src/core/index.ts](../src/core/index.ts),
[src/dom/index.ts](../src/dom/index.ts),
[src/islands/index.ts](../src/islands/index.ts) ·
[Architecture](./architecture.md).

**The shape of the package.** Three public API layers (`core`, `dom`,
`islands`) are exposed through four source entry points — the root entry is a
facade that re-exports the three — plus `domjuggler/standalone`, a single-file
build of the root barrel for no-bundler pages. All four barrels are
hand-written and re-export a curated set of names — never `export *`. Internal
helpers (`src/internal/*`, island scanning, prop parsing) are exported by
**no** barrel, so they cannot leak into the public surface by accident.

| Import specifier | Source barrel | What it gives you |
|---|---|---|
| `domjuggler` | [src/index.ts](../src/index.ts) | everything (re-exports the three layers below) |
| `domjuggler/core` | [src/core/index.ts](../src/core/index.ts) | reactivity only, DOM-free |
| `domjuggler/dom` | [src/dom/index.ts](../src/dom/index.ts) | bindings + `enhance`/`mount` + `when`/`each` |
| `domjuggler/islands` | [src/islands/index.ts](../src/islands/index.ts) | the islands runtime |
| `domjuggler/standalone` | [src/index.ts](../src/index.ts) (separate single-file build) | the same surface as `domjuggler` for no-bundler pages |

**Key questions to answer:**
- The `exports` map has six keys — the five above plus `./package.json`. What
  is `./standalone`, and why does it map to a *different* built file but the
  *same* types?
- `src/index.ts` adds zero runtime logic. What is its only job?

*Where it's answered:* the `exports` field in [package.json](../package.json) and
[src/index.ts](../src/index.ts) directly; written out in
[Architecture → Package Boundaries](./architecture.md#package-boundaries). The
two build configs explain the standalone split:
[tsdown.config.ts](../tsdown.config.ts) (code-split, for
bundlers) vs [tsdown.standalone.config.ts](../tsdown.standalone.config.ts) (one
self-contained file, `dts: false` so it reuses the main `dist/index.d.ts`).

**Verify:** [tests/unit/exports.test.ts](../tests/unit/exports.test.ts)
pins the exact runtime export lists for every public layer and confirms island
internals stay private. Read the barrels alongside it for type-only exports.
Run `npm run test:unit`; the test passes. You now know the shape of everything
the rest of the tour explains.

---

## Phase 1 — Ownership & cleanup: the spine

**The problem.** Reactivity is dangerous on its own. The moment you write
`effect(() => text(node, count))`, you have created a *subscription* (the effect
listens to `count`) and a *side effect* (it touches the DOM). Multiply that by a
page full of widgets, and the question that decides whether the library is usable
is: **when a widget goes away, how do you guarantee every effect, listener,
timer, and child scope it created goes away too — with nothing left subscribed to
a dead node?** domjuggler answers this *before* it does any reactivity, with an
ownership tree. This is why it is Phase 1: everything later (effects, memos,
regions, `enhance`, islands) hangs its teardown here.

> The single most important file in the codebase. Understand it first and
> everything else clicks.

**Read:** [src/internal/owner.ts](../src/internal/owner.ts) — it is short enough
to read in one sitting.

**The data structure.** An `Owner` is just
`{ children, cleanups, finalizers, parent, disposed, parentIndex, childTombstones }`
([owner.ts](../src/internal/owner.ts)). Owners form a tree via `parent`
and `children`; disposing a node disposes its whole subtree. The last two
fields are detach bookkeeping: a removed child leaves an `undefined` tombstone
in its parent's `children` slot instead of splicing the array, and
`compactChildren()` reclaims slots once tombstones pile up — that is what makes
disposing one sibling among thousands amortized O(1)
(locked by [tests/unit/owner-detach.test.ts](../tests/unit/owner-detach.test.ts)).
There is one shared `activeOwner` cell
([execution-context.ts](../src/internal/execution-context.ts)) — the "who owns
work created right now" pointer — exposed through `owner.ts`. When
`effect`/`root`/`enhance` run your code, they install that owner first, so any
`onCleanup` you call lands on the right node automatically. That
implicit-context trick is what lets the API stay so terse.

**The two teardown verbs — this is the crux of the file.** There are two ways an
owner is torn down, and the difference is the whole point:

| | [`clearOwner`](../src/internal/owner.ts) | [`disposeOwner`](../src/internal/owner.ts) |
|---|---|---|
| Sets `disposed`? | **No** | **Yes** (+ detaches from parent) |
| Runs finalizers? | **No** | **Yes — first** |
| Runs children + cleanups? | Yes | Yes |
| Used for | an effect/memo **re-running** | permanent **disposal** |

Why two? Because an effect that *re-runs* must release the previous run's
children and cleanups but **stay alive in the graph** — so it calls `clearOwner`.
An effect that is *disposed* must additionally **leave the dependency network**,
so `disposeOwner` runs **finalizers first** ([owner.ts](../src/internal/owner.ts)).
The finalizer is exactly the "unsubscribe me from my sources" callback that
`createMemo`/`createEffect` register (you will meet it in Phase 2). Running it
*before* user cleanups guarantees a node is out of the graph before any cleanup
can trigger more reactive work — no resurrection mid-teardown.

`runCleanupList` also clears both active owner and computation cells while each
callback runs. Teardown is not part of the effect or memo that happened to
trigger it: reads cannot become ambient dependencies, and a nested `onCleanup()`
is ownerless and therefore a silent no-op. Both cells live in
[execution-context.ts](../src/internal/execution-context.ts), below the graph,
owner, and islands layers, so any runtime teardown can establish that context.

**Two low-level details that matter:**
- **LIFO, and ownership-transfer iteration.** `runCleanupList` drains with
  `pop()` ([owner.ts](../src/internal/owner.ts)) and `disposeChildren` walks
  **reverse** after `splice(0)`-ing the array ([owner.ts](../src/internal/owner.ts)).
  Splicing first *takes ownership of the list* so a cleanup that triggers more
  disposal can't make the loop visit a child twice. Resources release
  inner-to-outer, mirroring construction order.
- **First-error-wins, best-effort.** Every step runs even if one throws; the
  *first* error is kept and rethrown at the end (so teardown always completes,
  but failures still surface). The `NO_ERROR` symbol
  ([owner.ts](../src/internal/owner.ts)) — not a `!== undefined` check — exists so a
  cleanup doing `throw undefined` still rethrows instead of being read as "no
  error." **Remember this pattern**; Phase 8 shows it reused in five places.

**Trace:** `createOwner(parent)` → rejects a disposed non-null parent; otherwise
it pushes itself into `parent.children` (`createOwner(null)` deliberately creates
a detached root). Then `disposeOwner(parent)` → `disposeChildren` → recursive
`disposeOwner(child)`. Follow how one dispose at the top cascades through the
whole subtree.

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

**The problem.** Phase 1 gave you safe teardown. Now the central act: a signal
changes, and *something* must (a) find exactly the computations that read it,
(b) run each of them **once**, (c) in an order where nobody reads a stale value,
and (d) skip work that doesn't actually need redoing. Do this wrong and you get
either missed updates or the classic "glitch" — a diamond dependency where a node
recomputes twice or with one fresh and one stale input. This file is domjuggler's
answer: a fine-grained, glitch-free, **synchronous** push-pull graph. It is the
heart of the library and the densest read in the tour, so take it in six passes.

> Don't try to swallow this file whole — follow the six sub-sections.

**Read:** [src/internal/graph.ts](../src/internal/graph.ts).

### 2a — The data model (the vocabulary everything else uses)

Three node types — `SignalNode` / `MemoNode` / `EffectNode`
([graph.ts](../src/internal/graph.ts)) — plus a small set of
module-level state ([graph.ts](../src/internal/graph.ts)). Two low-level
choices to notice and ask "why":

- **`sources: Map<SourceNode, number>`** on every computation, not a `Set`. The
  number is a **version snapshot** taken when the dependency was read. That
  snapshot is the entire basis for "did anything I read *actually* change?" later
  — a plain set couldn't answer that.
- **`subscribers: Set<ComputationNode>`** on every source — the reverse edges,
  so a write can find its dependents in O(1) each.

The node's `state` is a five-value colour machine. Internalise this table; the
rest of the file is just transitions between these:

| State | Meaning | Set when |
|---|---|---|
| `clean` | value current, no work needed | after a successful recompute |
| `check` | a source *might* have changed — verify first | something upstream of a **memo** went dirty |
| `dirty` | a source *definitely* changed — must recompute | a **direct** source changed |
| `running` | executing now (re-entry guard) | during its own recompute/run |
| `disposed` | gone from the graph for good | the owner finalizer ran (Phase 1) |

The module singletons (`activeComputation` and `activeOwner` in
[execution-context.ts](../src/internal/execution-context.ts), plus `batchDepth`,
`executionDepth`, `flushing`, and `effectQueue` in `graph.ts`) are the "current
context" — every read/write/flush decision keys off them. They are exactly the
`let`s that force one-instance-per-page.

### 2b — Read & track (the *pull* / subscribe side)

`readSignal` → `trackSource` ([graph.ts](../src/internal/graph.ts)). Tracking
records the edge **both ways** (source remembers subscriber; subscriber remembers
source + its current version) and is **skipped entirely when there is no
`activeComputation`**. That single guard is the whole secret of "reads inside an
effect subscribe; reads at the top level don't."

`readMemo` → `ensureMemo` ([graph.ts](../src/internal/graph.ts)) is **lazy**: a
memo recomputes on *read*, and only if it is `dirty` (or `check` *and* a source
truly changed). An unread memo never computes — that laziness is a feature.

### 2c — Write & propagate (the *push* side)

`writeSignal` ([graph.ts](../src/internal/graph.ts)) is small but every line
earns its place:
- **`Object.is` equality cutoff** ([graph.ts](../src/internal/graph.ts)):
  writing the same value is a no-op — no version bump, no propagation. Free
  short-circuit.
- bump `version`, `markSubscribersDirty`, then `flushIfNeeded`.

**The two-colour scheme — the glitch-free trick, and the single most important
idea in the file.** A *direct* subscriber of the changed signal is marked
**`dirty`** (via `markMemoDirty` / `markEffectDirty`). But everything
*downstream of a memo* is only marked **`check`** (via `markMemoCheck` /
`markEffectCheck`) — "a source of yours *might* have changed; don't recompute
yet, verify when asked." Marking propagates as a wave of `check` down the graph without recomputing anything. The recompute happens later, pulled
on demand, and that ordering is what stops a diamond (A→B, A→C, B&C→D) from
running D twice or with a stale half. (Note the `[...subscribers]` copy when
iterating: the set mutates as nodes resubscribe, so it iterates a snapshot.)

### 2d — Pull & recompute (where `check` gets resolved)

`recomputeMemo` ([graph.ts](../src/internal/graph.ts)) and `runEffect`
([graph.ts](../src/internal/graph.ts)) share one shape:

1. **`clearOwner` + `cleanupSources`** — drop the previous run's children and
   dependencies ([graph.ts](../src/internal/graph.ts)). Because deps are
   re-collected from scratch each run, dependencies are fully **dynamic**: an
   `if` that reads different signals on different runs subscribes to different
   things each time, automatically. This is `clearOwner` from Phase 1 doing its
   job.
2. set `state = 'running'`, run the user fn under `runComputation`, which installs
   both ambient cells through `runWithExecutionContext` and bumps `executionDepth`
   ([graph.ts](../src/internal/graph.ts)).
3. **`hasSourceChanged`** ([graph.ts](../src/internal/graph.ts)) resolves a
   `check`: for each source, ensure upstream memos first, then compare the stored
   version snapshot to the current version. The payoff lives at
   [graph.ts](../src/internal/graph.ts): **a memo bumps its own version only
   when its output actually changes** (`Object.is` again). So a memo that
   recomputes to the same value does **not** wake its subscribers — an equality
   cutoff that can prune whole subtrees of work.

### 2e — Schedule & flush (the timing model)

This sub-section is *why your updates appear when they do.*

- Effects don't run inline when marked dirty — they're pushed onto `effectQueue`
  with a `queued` dedup flag (`enqueueEffect`, [graph.ts](../src/internal/graph.ts)),
  so an effect can be marked ten times but runs once per flush.
- The FIFO queue drains with a forward cursor rather than removing its first
  item repeatedly, so a write that fans out to thousands of independent
  effects remains linear in queue width.
- `flushIfNeeded` ([graph.ts](../src/internal/graph.ts)) flushes **only when
  `batchDepth === 0 && executionDepth === 0 && !flushing`.** Read that condition
  slowly — it is the entire update-timing model in one line:

  | Where the write happens | What you observe |
  |---|---|
  | top level (no batch, no running computation) | effects flush **synchronously, before the next statement** |
  | inside a running effect/memo (`executionDepth > 0`) | writes are **queued**, drained after the outermost run finishes |
  | inside `batch()` (`batchDepth > 0`) | queued, drained once on the outermost batch exit |

  (Event handlers are *not* auto-batched — wrap multi-write handlers in `batch()`.)
- `flushEffects` ([graph.ts](../src/internal/graph.ts)) drains FIFO and guards
  runaway loops by limiting how many times the **same effect** can run in one
  flush ([graph.ts](../src/internal/graph.ts)) → "Reactive update depth
  exceeded." The offending effect is disposed before the unread queue tail is
  cleared, so later writes cannot restart the same loop; unrelated effects stay
  live. Queue width is deliberately not the limit: thousands of independent
  effects may legitimately react once to the same write.
- Re-entrancy guards: a node found `'running'` throws "Circular reactive update
  detected." And `markEffectCheck` has a subtle case
  ([graph.ts](../src/internal/graph.ts)): an effect that writes a memo it
  depends on *while running* is rescheduled (`running → dirty`) rather than
  re-entered — turning would-be recursion into a follow-up pass.

### 2f — Batch, untrack, and error handling

- `runBatch` ([graph.ts](../src/internal/graph.ts)) increments `batchDepth` and,
  on the **outermost** exit, flushes — **even if the body threw**, so observers
  still see the writes that completed before the throw.
- `runUntracked` ([graph.ts](../src/internal/graph.ts)) uses
  `runWithComputation(null, ...)` so reads don't subscribe — *without* touching
  the owner, so cleanups still register correctly.
- Flush errors are first-error-wins too (Phase 1's pattern again): a throwing
  effect doesn't stop the queue draining
  ([graph.ts](../src/internal/graph.ts)).

**Experiments (predict first!):**

1. **Glitch-free diamond.** A → memo B, A → memo C, effect D reads B and C.
   Write A once. How many times does D run? (Once — thanks to 2c.)
2. **Equality cutoff.** `const even = memo(() => n() % 2 === 0)`; effect reads
   `even()`. Set `n` `0 → 2 → 4`. Does the effect re-run? (No — `even` stays
   `true`, version never bumps; that's 2d.)
3. **Sync vs queued timing.** Top-level `setN(1)`, then read a value an effect
   wrote — already updated. Now do two writes *inside* an effect and watch them
   coalesce (2e).
4. **Depth guard.** An effect that writes the signal it reads → watch
   "Reactive update depth exceeded." fire.

**Verify:** [tests/unit/core-reactivity.test.ts](../tests/unit/core-reactivity.test.ts)
is the executable spec for this phase — read it. Then `npm run bench` and
connect each benchmark (wide fan-out, diamonds, batching,
[bench/core.bench.ts](../bench/core.bench.ts)) to the code path you just learned.

---

## Phase 3 — Core public wrappers: the thin veneer

**The problem.** You have now read the engine in its raw, internal form
(`createSignal`, `createEffect`, `runBatch`…). But users import `signal`,
`effect`, `batch`. **What is the distance between the public name and the
machinery?** Almost zero — and confirming that is the point of this short phase.
It also pins down the exact behaviour *contracts* (in the JSDoc) that the DOM
layers above will rely on.

**Read:** [signal.ts](../src/core/signal.ts) · [memo.ts](../src/core/memo.ts) ·
[effect.ts](../src/core/effect.ts) · [batch.ts](../src/core/batch.ts) ·
[root.ts](../src/core/root.ts) · [cleanup.ts](../src/core/cleanup.ts) ·
[untrack.ts](../src/core/untrack.ts) · [types.ts](../src/core/types.ts).

Each file is a documented one-liner over Phase 1/2 internals. The value here is
the *mapping* and the local JSDoc contracts; the
[API Reference](./api.md) is the canonical public-surface reference. Four spots
reward a pause:

- `effect()` ([effect.ts](../src/core/effect.ts)) has one generic signature
  that rejects Promise-like results. Its synchronous body can return a
  `Cleanup` or rely on `onCleanup()`; both paths belong to that effect run.
- `root()` ([root.ts](../src/core/root.ts)) disposes itself if setup throws — the
  only error path in the core wrappers, and the safety net `enhance` builds on
  in Phase 5.
- `memo` read-after-dispose: a disposed memo answers from cache so enclosing
  cleanups can read derived values during teardown. It throws only when it never
  computed and therefore has no cached value
  ([graph.ts](../src/internal/graph.ts)). Find the teardown test for this.
- `types.ts` is the shared vocabulary (`Accessor`, `Setter`, `MaybeAccessor`,
  `Cleanup`) used by *every* layer above — `MaybeAccessor` in particular is the
  type that lets the DOM bindings in Phase 4 accept "static value or reactive
  accessor" through one parameter.

**Verify:** the `core reactivity` and `exports` unit tests already cover these.
You now fully understand the `core` module — half the library.

---

## Phase 4 — Reactivity meets the DOM: the bind bridge

**The problem.** Here is the hinge of the whole library. `core` deliberately
knows nothing about the DOM — so **how does a number in a signal become a live
character on the page?** And how do you accept *either* a plain value *or* a
reactive accessor at every binding without duplicating code? The answer is one
~25-line helper that every write binding funnels through. Cross this bridge and
"reactive DOM" stops being magic.

**Read, in order:** [src/internal/utils.ts](../src/internal/utils.ts) →
[src/dom/bind.ts](../src/dom/bind.ts) → [text.ts](../src/dom/text.ts) →
[attr.ts](../src/dom/attr.ts) → [prop.ts](../src/dom/prop.ts) →
[class-list.ts](../src/dom/class-list.ts) → [style.ts](../src/dom/style.ts).

**The bridge is `bindValue`** ([bind.ts](../src/dom/bind.ts)). It branches on
"is this a function?" and that branch is the entire design:

- **Static value** → one `untrack`ed write, return `noop`. **No effect is
  allocated** — `text(node, 'hi')` costs nothing reactive. This is why the
  bindings are cheap to use everywhere.
- **Accessor** → an `effect` that reads the accessor (tracked, so it
  re-runs on change) and then writes **inside `untrack`**. *Why untrack the
  write?* Because writing a DOM property can itself read signals (think a setter
  that consults other state), and those reads must **not** become dependencies of
  the binding. This untrack-the-write rule is load-bearing — without it bindings
  would accumulate phantom dependencies.

Every binding is then a 3-line call to `bindValue` with a different write
function:

| Binding | Writes | Update strategy | Note |
|---|---|---|---|
| `text` | `node.textContent` | **replace** children with one text node (none for `''`) | `null`/`undefined` → `''`, else `String()` |
| `attr` | `setAttribute` / `removeAttribute` | set or remove | `false`/`null`/`undefined` **remove** (ARIA caveat) |
| `prop` | `node[name] = v` | raw IDL property assignment | for `value`, `checked`, …; never bind untrusted to sink-like names |
| `classList` | `classList.toggle`/`remove` | **controlled patch** — touches only its own keys | string / array / record |
| `style` | `style.setProperty` / direct | **controlled patch** — touches only its own keys | property record |

Two are worth studying closely because they encode the library's philosophy:

- `classList` and `style` are **controlled patchers**: they remember the keys
  they set last time (`previousKeys`) and only remove *those*, so unrelated
  classes / inline styles already on the server-rendered element survive. That is
  the **enhancement-first** principle showing up at the lowest level — compare
  with `text`, which fully owns and replaces its node's children.
- `style` ([style.ts](../src/dom/style.ts)) uses `setProperty()` for custom and
  kebab-case names, and direct CSSOM assignment for camelCase names. It ignores
  non-style members such as `cssText` rather than letting a record replace the
  element's entire inline declaration block.

**Key question:** which bindings return a *real* cleanup vs `noop`, and when does
it matter? (Only accessor bindings outside an owner scope — inside `enhance`/`root`
the effect is owner-disposed for you. That connection is Phase 5.)

**Verify:** [tests/browser/dom-bindings.browser.test.ts](../tests/browser/dom-bindings.browser.test.ts)
— `npm run test:browser`, read the `DOM bindings` suite. Note the ARIA edge case
for `attr` (`false` removes the attribute).

---

## Phase 5 — Scopes over the DOM: `enhance`, `mount`, `on`

**The problem.** Phase 4 binds a *single* node. A real widget binds many, adds
listeners, starts timers — and all of it must share **one lifetime** and **one
teardown switch**. So: **how do you give a chunk of setup code an owner scope,
auto-collect everything it creates, and tear it all down with one call — without
leaking even if a cleanup throws?** And how does the same primitive express both
"enhance server HTML" and "own this container"? This phase combines Phase 1
(ownership) with Phase 4 (bindings) into the API users actually start with.

**Read:** [enhance.ts](../src/dom/enhance.ts) · [mount.ts](../src/dom/mount.ts)
· [on.ts](../src/dom/on.ts).

- **`enhance()`** is `root()` + your `setup` + a **combined, idempotent
  teardown**. The teardown runs your cleanup *then* `dispose`, via `runAll`
  ([enhance.ts](../src/dom/enhance.ts)) — so **`dispose` still runs even
  if your cleanup throws** (owned effects never leak through a teardown error),
  and a `disposed` flag makes a second call a no-op. This is the Phase 1 owner
  tree wearing a DOM-shaped hat.
- **`mount()`** is *literally* `root.replaceChildren()` then `enhance()`
  ([mount.ts](../src/dom/mount.ts)). That one extra line **is the SSR
  boundary:**

  | | `enhance(root, setup)` | `mount(root, setup)` |
  |---|---|---|
  | Existing children | **preserved** | **cleared** first |
  | Who owns the container | the server markup; you augment it | the client; you own it |
  | Use for | progressive enhancement / hydration | client-rendered region / SPA |

  Because no HTML is diffed, neither path has a virtual-DOM
  hydration-mismatch failure mode.
- **`on()`** ([on.ts](../src/dom/on.ts)) adds the listener, calls
  `onCleanup(remove)`, **and** returns the cleanup — so it works both inside a
  scope (auto-removed) and standalone (you hold the cleanup). That dual contract
  ("scope-aware but also usable bare") is the template for every lifecycle-owning
  helper in the library.

**Trace (the enhancement call flow, end to end — this stitches four phases
together):** `enhance(el, setup)` → `root()` creates an owner (P1) → `setup` runs
under that owner → `on()`/`text()` register cleanups/effects on it (P4) →
setup cleanup is owner-registered through an exactly-once wrapper → explicit
cleanup runs `runAll([cleanupOnce, dispose])` or enclosing disposal cascades
through `disposeOwner` (P1) → each binding's effect leaves the graph (P2).

**Verify:** [tests/browser/smoke.browser.test.ts](../tests/browser/smoke.browser.test.ts)
for the happy path; the `binding lifecycle leaks` / `mount replacement leaks`
suites in [tests/browser/leaks.browser.test.ts](../tests/browser/leaks.browser.test.ts)
for the teardown guarantees.

---

## Phase 6 — Anchored regions: the hard part

**The problem.** Everything so far updates the *contents* of nodes that already
exist. But real UIs **add, remove, and reorder nodes**: a panel toggles, a list
gains and loses rows. The naive fix — re-render the parent — throws away DOM
state (focus, scroll, inputs) and is exactly the VDOM cost domjuggler refuses.
So the real question: **how do you own a precise slice of the DOM, swap or
reconcile just that slice, keep stable nodes stable across reorders, and tear
down the reactivity of removed nodes — with no parent re-render?** This is the
most intricate code in the repo because it has to satisfy Phases 1, 2, and 5 all
at once. Read the shared machinery first; it makes both operators short.

**Read, in order:** [src/dom/region.ts](../src/dom/region.ts) →
[when.ts](../src/dom/when.ts) → [each.ts](../src/dom/each.ts).

### The shared machinery (`region.ts`)

- **Comment anchors.** `createAnchors` ([region.ts](../src/dom/region.ts))
  inserts a pair of comment nodes (`<!--when-->`/`<!--/when-->`). Content lives
  *between* them, so the operator owns an exact DOM range and never touches
  siblings — the surgical-slice mechanism in one move.
- **`toNodeArray`** ([region.ts](../src/dom/region.ts)) flattens a render
  result (node / fragment / array / nullish). It captures a fragment's children
  **before** insertion, because inserting a fragment empties it.
- **`captureRegionOwner`** ([region.ts](../src/dom/region.ts)) — *the
  key insight of the whole phase, and the reason regions don't leak.* Branch/row
  scopes are parented to the owner active **when the operator was created**, not
  to the controlling effect. Why does that matter? The controlling effect
  `clearOwner`s its children on every re-run (Phase 2d). If rows were children of
  that effect, **every reconcile would destroy and rebuild every row.** Parenting
  them to the region owner instead lets a row **survive the controlling effect's
  re-runs**: it is disposed only when its own key leaves the list during
  reconcile (`each`) or its branch flips away (`when`) — or when the surrounding
  scope disposes — never just because the effect re-ran. This is Phase 1 and
  Phase 2 interacting in a way you could only design once you understood both.
- **`renderScope`** ([region.ts](../src/dom/region.ts)) ties it
  together: `runWithOwner(regionOwner, () => root(...))`, render **untracked**,
  register node removal as an `onCleanup` **before inserting** (so a mid-insert
  throw still detaches whatever made it in), then insert. A commit predicate
  checked before insertion lets `when`/`each` dispose a self-cancelled incoming
  scope and return `null` without touching detached anchors; otherwise it returns
  `{ dispose, nodes }`.

### `when` — conditional swap

The controlling `effect` ([when.ts](../src/dom/when.ts)) reads `condition`
(tracked) and does everything else **untracked**. The crucial optimisation is the
**flip guard** ([when.ts](../src/dom/when.ts)): `if (rendered && visible
=== shown) return`. An upstream signal can change a hundred times, but as long as
the *boolean* doesn't flip, the active branch's DOM and internal state are left
**completely untouched** — no churn. The swap itself uses an `ErrorSink` so a
throwing *outgoing* cleanup normally surfaces *after* the incoming branch
renders. If that cleanup disposes the region, the state guard stops the swap
instead (Phase 1's pattern, applied to DOM).

A branch-render failure terminates the controlling effect. Because `when`
disposes the outgoing scope before it creates the incoming one, rollback leaves
the anchors empty rather than keeping two branches' effects alive together.

### `each` — keyed list reconciliation

The densest function in the repo: `reconcile`
([each.ts](../src/dom/each.ts)). Its job is to turn "old rows" + "new
items" into the minimal-ish set of mounts, moves, and disposes. Walk it slowly:

1. **Sync from the start** ([each.ts](../src/dom/each.ts)) — reuse leading rows
   whose key is unchanged (the common "append/prepend" fast path).
2. **Sync from the end** ([each.ts](../src/dom/each.ts)) — same from the tail.
3. Then one of three cases:

   | Case | Condition | Action |
   |---|---|---|
   | only new remain | [each.ts](../src/dom/each.ts) | mount the new rows |
   | only old remain | [each.ts](../src/dom/each.ts) | dispose the leftover rows |
   | mixed middle | [each.ts](../src/dom/each.ts) | build a `key → newIndex` map, reuse matches, create the unmatched, **place right-to-left** carrying the reference node leftward (`refAfter`, [each.ts](../src/dom/each.ts)), and only then dispose the leftover rows |

   The right-to-left placement is a deliberate low-level choice: seeding the
   insertion reference once and carrying it leftward keeps placement **linear**
   even when some rows render no nodes, where a per-row forward rescan could
   degrade toward O(n²).

   Deferring removal is also the rollback boundary: if a new row throws, only
   rows created by that attempt are disposed. The controlling effect terminates,
   but the previously committed row scopes remain attached to the region owner,
   so their own bindings continue updating until the region is disposed.

Three design decisions to internalise: there is **no longest-increasing-subsequence
pass** — correctness and linear common-case behaviour are chosen over strictly
minimal DOM moves (a reordered middle may move more than necessary). And
**`render` runs once per key** — identity *is* the key. Each row owns small item
and index signals, and render receives their accessors, so same-key replacement
objects and current positions stay reactive without re-running render. Finally,
placement uses native `moveBefore()` where available so focus, animations,
media, and iframe state survive moves; WebKit takes the `insertBefore()` order
fallback.

**Experiment:** build an `each` over a signal array. (1) Reorder two items —
confirm their nodes **move**, not re-render (log inside `render`), while
`index()` changes. (2) Replace an object with a fresh object carrying the same
key — confirm `item()` publishes it and the row updates without render running
again. Predict both first.

**Verify:** [tests/browser/regions.browser.test.ts](../tests/browser/regions.browser.test.ts)
(`when`, `each`, `region teardown errors`) is the spec; the `region lifecycle
leaks` suite in `leaks.browser.test.ts` proves disposal is clean; `npm run bench`
includes [bench/regions.browser.bench.ts](../bench/regions.browser.bench.ts).

---

## Phase 7 — Islands: host-agnostic lazy hydration

**The problem.** Everything so far assumes you run setup code immediately. But a
content-heavy page shouldn't ship and execute JS for every widget on load — you
want each interactive region to **activate on its own schedule** (on idle, when
scrolled into view, when a media query matches) and you want this to work over
HTML from *any* generator without coupling to it. That raises hard sub-problems:
the module load is **async**, so an element can be removed or re-added *while its
code is still loading* — how do you avoid acting on a stale result? This phase is
a small but careful state machine layered on the cancellation primitive from
`scheduler.ts`.

**Read, in order:** [src/internal/scheduler.ts](../src/internal/scheduler.ts) →
[islands/scan.ts](../src/islands/scan.ts) →
[islands/props.ts](../src/islands/props.ts) →
[islands/strategies.ts](../src/islands/strategies.ts) →
[islands/types.ts](../src/islands/types.ts) →
[islands/runtime.ts](../src/islands/runtime.ts).

**Start with the small pieces:**
- `scheduleTask` ([scheduler.ts](../src/internal/scheduler.ts)) —
  `queueMicrotask` + a `cancelled` flag. The cancellation primitive everything
  else is built on: schedule work, get back a way to call it off.
- `collectIslands` ([scan.ts](../src/islands/scan.ts)) — checks the root itself
  *and* its descendants, dedups with a `Set`.
- `parseJsonAttribute` ([props.ts](../src/islands/props.ts)) — returns the
  fallback when the attribute is missing and throws on malformed JSON, letting
  the normal hydration error policy expose bad markup.
- `scheduleHydration` ([strategies.ts](../src/islands/strategies.ts)) — the four
  activation strategies, each with the **same shape**: schedule, return a cancel.

  | `data-client` | Mechanism | Fallback |
  |---|---|---|
  | `load` (default) | `queueMicrotask` | — |
  | `idle` | `requestIdleCallback` + optional `idleTimeout` | `setTimeout(…, 1)` |
  | `visible` | `IntersectionObserver` + optional `visibleRootMargin` | scheduled load |
  | `media` | `matchMedia` + `change` | missing/empty query reports an error; an already matching query schedules load |

**Then the state machine — `createIslandRuntime`
([runtime.ts](../src/islands/runtime.ts)).** It tracks every island
through five collections ([runtime.ts](../src/islands/runtime.ts)):

| Collection | Holds | Purpose |
|---|---|---|
| `hydrated` | `Set<Element>` | elements whose `init` completed |
| `active` | `Map<Element, Cleanup>` | the cleanup for each live island |
| `pending` | `Map<Element, HydrationTask>` (promise + token) | the latest hydration task per element — dedups concurrent calls for that generation |
| `scheduled` | `Map<Element, Cleanup>` | cancel fn for a deferred (not-yet-fired) activation |
| `tokens` | `Map<Element, number>` | monotonic guard to detect **stale module resolutions** |

The flows worth tracing:

- **Pending-task publication** in `hydrate`
  ([runtime.ts](../src/islands/runtime.ts)) — the generation and promise are
  stored before `getName` or `resolve` starts on the next microtask. A resolver
  that synchronously calls `hydrate` or `scan` for the same element therefore
  reuses the current generation; synchronous disposal can invalidate it before
  user resolver code begins.
- **Scheduling commit guards** in `schedule`
  ([runtime.ts](../src/islands/runtime.ts)) — `getStrategy` and `getMediaQuery`
  are user callbacks and may synchronously re-enter or dispose the runtime. A
  schedule is stored only if its token is still current; otherwise its platform
  timer, observer, or listener is cancelled. A stale callback error likewise
  clears only the token owned by that call.
- **The token guard** in `hydrate` ([runtime.ts](../src/islands/runtime.ts))
  — this is the answer to the async-staleness problem. The function snapshots
  `currentToken`, then re-checks `tokens.get(element) === currentToken` at every
  point where control could have left it: on entry, after `getName`, after async
  `resolve`, after `getProps`, and after synchronous `init` (which may dispose
  reentrantly). A moved token prevents `init`; a moved token *during* init
  disposes the returned cleanup instead. The rule behind the list: **every user
  callback is a re-entry point**, so each one is followed by a recheck rather
  than only the `await`s. The `finally` block reclaims tokens so failed/no-op
  hydrations don't slowly retain detached elements. A replacement resolve
  proceeds without waiting for a stale one.
- **The placement guard** in `hydrate`, interleaved with the token checks — the
  answer to the *staleness of the DOM itself*. A generation started by `scan()`
  carries a `ScanPlacement`, and `isStillPlaced` runs at the same four points
  before `init`. A host that has been disconnected — by a swapped route, a
  parent island's `mount()`, or a plain `remove()` — cancels **silently**,
  because a removed island is an ordinary lifecycle outcome rather than a
  failure. Containment in the scanning root substitutes for being connected only
  when that root is an **ordinary `DocumentFragment`, excluding `ShadowRoot`** —
  a type-based test, with no connectivity sampled and no history inferred. That
  narrowness is what makes it safe: an ordinary fragment empties when inserted,
  so it stops vouching for its children, whereas a shadow root never empties and
  would vouch for an island long after its host was removed. Containment alone
  could never be the test either, since a removed subtree still contains its
  descendants. A generation started by direct `hydrate()` carries no placement
  and skips the check entirely.
- **The error policy.** Scheduled `scan` failures route to `onError`
  (default `console.error`); a **direct `hydrate()` call rejects to its caller**
  instead ([runtime.ts](../src/islands/runtime.ts)). A throwing
  `getStrategy`/`getMediaQuery` is treated as a per-island background failure,
  not a scan-wide crash (handled in `schedule`).
- **`normalizeIslandInit`** ([runtime.ts](../src/islands/runtime.ts))
  accepts `{ init }` and `{ default: fn }`, covering named and direct default
  ESM exports. The resulting synchronous `init` may return cleanup, `null`, or
  `undefined`; Promises and other values fail hydration through the
  direct/scheduled error policy above.
- **`destroy`** ([runtime.ts](../src/islands/runtime.ts)) disposes the
  *union* of every tracked element, best-effort (Phase 1 again).

**Security note worth reading in full:** the `resolve` doc
([types.ts](../src/islands/types.ts)) — `data-island` is markup-controlled
input that becomes an `import()` specifier, so it must be validated or
allowlisted. This is the one place island markup can reach a dangerous sink, and
it ties directly into Phase 8.

**Verify:** [tests/browser/islands.browser.test.ts](../tests/browser/islands.browser.test.ts)
(covers `onError`, all four strategies, module and prop defaults, cross-realm
discovery, and retry/disposal robustness) and [tests/unit/islands-token-leak.test.ts](../tests/unit/islands-token-leak.test.ts)
(proves the token reclamation in that `finally` actually prevents retention).

---

## Phase 8 — Cross-cutting patterns: what makes it cohere

**The problem.** You've now seen every layer top to bottom. But a codebase isn't
its files — it's the handful of ideas repeated across them that make the whole
thing trustworthy. **What are the patterns that recur everywhere, and why were
they chosen?** Recognising these is what turns "I read the files" into "I
understand the design."

**1. Best-effort, first-error-wins teardown.** Read
[src/internal/error-sink.ts](../src/internal/error-sink.ts) — `createErrorSink`
(`run`/`rethrow`) and `runAll`. Now notice you've already met this idea three
times: inline in `owner.ts` (the hot path keeps its own variant for speed,
Phase 1), and *consumed* in `when`/`each` (Phase 6), `enhance` (Phase 5), and the
islands runtime (Phase 7). The recurring `caught` boolean / `NO_ERROR` sentinel
(never a `!== undefined` check) is the deliberate choice that keeps a
`throw undefined` from being read as success. **Why it matters:** teardown must
*always* complete — half-torn-down state leaks memory and DOM — but errors must
still surface. This pattern is how the library gets both at once.

**2. No HTML sinks (security by construction).** Read the
[Trusted Types and HTML Sinks](./architecture.md#trusted-types-and-html-sinks)
section of Architecture and [SECURITY.md](../SECURITY.md), then the enforcement:
[scripts/check-no-html-sinks.mjs](../scripts/check-no-html-sinks.mjs) and its test
[tests/unit/check-no-html-sinks.test.ts](../tests/unit/check-no-html-sinks.test.ts).
You can now confirm the claim yourself from what you read: `text` writes
`textContent` (P4), regions insert real nodes between comments (P6), and
islands delegate loading to the caller's `resolve` function (which may use
`import()`) (P7) — there is no banned sink usage
(`innerHTML`/`eval`/`<script>` & co.) in the **library source or the teaching
surfaces** (README, docs, examples, JSDoc). Run `npm run check:sinks`. (The guard
carries a small `DENYLIST` — `AGENTS.md`, the guard script and its own fixtures,
and the one allowlisted test helper — files that *deliberately* show the banned
forms; everything else is scanned.) The caller-owned exceptions are `attr`/`prop`
(you can still bind a string to a sink-like property — that's your
responsibility, not the library's).

**3. The build & gate.** Skim [tsdown.config.ts](../tsdown.config.ts) (chunked
multi-entry build) vs [tsdown.standalone.config.ts](../tsdown.standalone.config.ts)
(single-file no-bundler artifact), and [vitest.config.ts](../vitest.config.ts)
(separate `unit` + `browser` projects). Then read the `check` script in
[package.json](../package.json): build fresh → lint → sink guard → typecheck
(lib + examples + scripts) → full Chromium/Firefox/WebKit matrix → `publint` +
`attw`. The built-example Chromium smoke also serves every HTML page with the
Trusted Types CSP. That one command is the contract every change must satisfy;
`check:links` validates this document's links and heading anchors in the same
gate.

---

## Phase 9 — Capstone: prove you understand it

**The point.** Reading is recognition; explaining and changing are recall. These
four exercises force you to reconstruct the story from memory — and your
mispredictions are a precise map of where your mental model is still wrong.

1. **Trace a click, end to end.** From
   `on(button, 'click', () => setCount(...))` to the `textContent` updating, name
   every function the value passes through: `on` → `writeSignal` →
   `markSubscribersDirty` → `flushIfNeeded` → `flushEffects` → the `text`
   binding's effect → `bindValue`'s write. (Phases 2, 4, 5.)

2. **Trace a `visible` island, end to end.** From `runtime.scan()` to `init`:
   `scan` → `collectIslands` → `schedule` → `scheduleHydration`
   (`IntersectionObserver`) → intersection fires → `hydrate` → `resolve` → token
   check → `normalizeIslandInit` → `init` → cleanup stored in `active`. Where
   exactly could a moved token make the result get discarded? (Phase 7.)

3. **Add a binding — on a throwaway branch, to feel the seams.** A *learning
   exercise, not a contribution*: the public surface is curated on purpose
   ([Architecture](./architecture.md)), so don't actually grow it without an
   explicit API decision. Implement `toggleAttr(node, name, accessor)` (like
   `attr` but always boolean) following the `bindValue` pattern, wire it through
   [src/dom/index.ts](../src/dom/index.ts) and `src/index.ts`, mirror an existing
   browser test, and make `npm run check` pass. You'll touch export curation
   (P0), the bind bridge (P4), and the test shape at once — then throw the branch
   away.

4. **Predict-then-verify on a tricky test.** Pick three cases from
   `core-reactivity.test.ts` you find non-obvious (memo-disposed reads, the
   circular-update guard, batch-with-throw). Predict the assertion before reading
   it. Each miss points you back to a specific Phase 2 sub-section.

---

## Appendix A — Internal invariants cheat sheet

The rules the code quietly relies on. If you remember nothing else, remember
these:

- **Module singletons** (`execution-context.ts`: `activeComputation`,
  `activeOwner`; `graph.ts`: `batchDepth`, `executionDepth`, `effectQueue`) →
  **one domjuggler per page**.
- **Permanent owner disposal** runs the current owner's finalizers, recursively
  disposes its child owners, and then runs the current owner's user cleanups.
  A memo child is therefore finalized before an enclosing cleanup can read its
  cache. `clearOwner` (re-run) does **not** run finalizers; `disposeOwner`
  (permanent) does.
- **Teardown is LIFO and best-effort, first-error-wins**, with a `NO_ERROR`/
  `caught` sentinel so `throw undefined` is never swallowed.
- **Dependencies are dynamic** — re-collected (`cleanupSources` then re-track)
  on every computation run.
- **Two-colour propagation** (`dirty` for direct subscribers, `check` downstream)
  + **per-source version snapshots** = glitch-free diamonds with minimal
  recompute. A memo **only bumps its version when its output changes**.
- **Timing:** flush happens only at `batchDepth === 0 && executionDepth === 0`.
  Sync outside computations; queued + deduped inside them. Event handlers are not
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
src/internal/execution-context.ts    (Phases 1–2, 7)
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
production. For the *why* behind the design choices, read
[Architecture](./architecture.md).
