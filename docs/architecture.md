# Architecture

This page is for people changing domjuggler. To learn the library, start with
[Docs Home](./README.md); for cleanup and memory leaks, read
[Lifecycle and Cleanup](./lifecycle-and-cleanup.md).

`domjuggler` has three public layers: `core` holds the reactive state, `dom`
connects it to real DOM nodes, and `islands` finds islands on a page and starts
them. The main rule: `core` knows nothing about the DOM, and `islands` stays
generic enough for any static-site generator, server, or other host to use.

## Package Boundaries

The [API Reference](./api.md) lists the public entry points. Everything else
stays private, including island scanning, props parsing, scheduling helpers,
and the internals of owners and of the reactive graph.

### One instance per page

The reactive graph keeps its state in module-level variables, so load exactly
one copy of domjuggler per page. Do not mix `domjuggler/standalone` with the
other entry points, or import from two different CDN URLs: signals created by
one copy will not trigger effects created by the other. See the
single-specifier note in
[Browser without a bundler](./browser-without-bundler.md#1-cdn-esmsh).

## Enhancement-first DOM Rule

`enhance()` never clears its root; `mount()` is the one exception, because your
script owns that container. What this means for server-rendered HTML is in
[Choosing `enhance()` vs `mount()`: the SSR boundary](./dom.md#choosing-enhance-vs-mount-the-ssr-boundary).

## Lifecycle State Rules

A user callback can dispose things or call back into the runtime. That holds
for setup, render, binding accessor, cleanup, island option, resolver, and
island `init` callbacks, and for DOM calls that run a custom element's
callbacks (a region inserting or moving nodes). So after calling one, code
must check that its owner, region, or island generation is still current
before it does more work.

Island generations follow the same rule, through a token the runtime checks
after each step that runs user code. What they guarantee is listed in
[Islands: Lifecycle Guarantees](./islands.md#lifecycle-guarantees).

A cleanup handle can outlive what it controlled: your code may keep the
function long after its owner, region, or island generation is gone. A kept
handle must not keep what it controlled in memory. So the runtime builds
each handle in a module-level function, where it can reach only a small object
holding the state it needs, and both calling the handle and disposing its
owner empty that object. On V8, functions created in the same call share the
variables that any of them use, so a handle created next to code that uses
your callback would keep that callback in memory.

This is an internal memory rule, not public behavior. Tests check it on the
source and on the built bundles, because a minifier that inlined those
module-level functions would bring the leak back while every source test still
passed. Both checks run on Node, so they verify V8 only. Other engines may
keep closure variables differently, and the cross-browser tests check
behavior, not memory. The public promise is about behavior instead: calling a
cleanup again does nothing, and stopped work stays stopped. It says nothing
about when garbage collection frees memory.

## Internal Invariants

These are the rules the implementation relies on. Changing any of them is an
architectural decision, not a refactor.

Some of these rules cover memos that are not pure: a memo whose code writes a
signal, disposes its owner, or reads the memo from its own cleanups, and code
that catches a memo's error. For those cases the rules describe what the
runtime tries to do, not a promise. Memos are meant to be pure (see
[Core Reactivity](./core.md#memofn)), so what such a memo's readers see is not
guaranteed.

Terms used below:

- A **computation** is a memo or an effect. The signals and memos it read on
  its last run are its **sources**, and it is their **subscriber**.
- Every signal and memo has a **version**, a number that goes up when its
  value changes.
- An **owner** collects the cleanups registered while it is current and the
  owners created inside it. Disposing it runs those cleanups and disposes those
  owners. `root()`, `enhance()`, `mount()`, every memo and effect, and every
  region branch and row create one.
- A **flush** runs the effects waiting in the queue.
- A computation's state is `clean` (up to date), `check` (a source may have
  changed), `dirty` (a source changed), `running`, or `disposed`. A memo whose
  last computation or dependency check threw is `errored`.
- A **dependency check** decides whether a `check` computation must run again.
  It goes through the sources in the order they were read, brings each memo
  source up to date, and stops at the first source whose version differs from
  the one the computation recorded.

The rules:

- **The runtime's state lives in module-level variables**: `activeComputation`
  and `activeOwner` in `execution-context.ts`, and `batchDepth`,
  `executionDepth`, `effectQueue`, and `nextEffectId` in `graph.ts`. Each copy
  of domjuggler has its own, hence one copy per page.
- **Clearing an owner for a rerun skips its finalizers; disposing it for good
  runs them.** Finalizers take a memo or effect out of the graph. `clearOwner`
  (before a rerun) disposes the child owners and runs the cleanups.
  `disposeOwner` (permanent) runs the finalizers first, then disposes the child
  owners, then runs the user cleanups. So a child memo is already finalized
  when an outer cleanup reads it, and that read gets the memo's cached value.
- **A memo's own teardown never starts it again.** Before a memo recomputes,
  its last run's cleanups run. If they read the memo untracked, they get that
  run's value, as they would after disposal. A computation that reads the memo
  from there throws `Circular reactive update detected.`, and so does a
  dependency check that reaches it (for example, those cleanups reading a memo
  that depends on it). Both need the new value, which cannot exist until those
  cleanups finish, and the old value would leave them stale.
- **Teardown runs newest first, keeps going after errors, and rethrows the
  first error.** Whether an error was caught is tracked apart from the error
  itself, so a thrown `undefined` is not lost. The order holds even when a
  cleanup disposes an outer owner partway through: an owner leaves its parent
  only after its own teardown, so the outer owner finishes it before running
  its own cleanups.
- **Dependencies are rebuilt on every run.** A computation drops its sources
  before each run and records the ones that run reads.
- **A write marks direct subscribers `dirty` and everything further downstream
  `check`.** Together with the versions each computation recorded, this
  handles diamonds, where two paths lead from one source to the same reader:
  the reader never sees a mix of old and new values, and nothing recomputes
  unless a source really changed. A memo's version goes up only when its value
  changes.
- **A run keeps the version from its first read of each source.** If a run
  writes a signal and then reads a memo again, the memo's newer version cannot
  hide that write from the check the write queued for the run. The run started
  from the old value, so it must run again.
- **Recovering from an error counts as a change.** After a computation or
  dependency check throws, the next successful computation bumps the version
  even if it returns the value from before the error, since a reader may have
  caught the error.
- **A dependency check repeats until a pass writes nothing.** The check brings
  memo sources up to date in read order, and a memo's code or cleanup may write
  a signal that an already-checked source depends on. So the computation
  becomes `clean` only after a pass that wrote nothing. Memos that keep writing
  each other's inputs never get there: they fail after 1,000 passes with
  `Reactive update depth exceeded.`
- **A memo recomputed during its own check is checked against its new
  sources.** That same code can write a source of the memo being checked and
  then read the memo, directly or through a memo that depends on it, which
  recomputes it in the middle of the check. The check then goes over the
  sources of that new run in a new pass, counted toward the same 1,000. So a
  source the new run dropped cannot make the memo compute again and hand its
  readers a value they never subscribed to. An error from a dropped source
  still reaches the read that started the check. A new result that is still
  `clean` survives that error. If a later write made it stale first, the next
  read computes the memo again, which can replace what the nested run created,
  and readers follow the new result. If the nested run itself failed and that
  code caught the error, the check computes the memo again, as any read of a
  failed memo does.
- **Effects run only when no batch and no computation is running**
  (`batchDepth === 0 && executionDepth === 0`). So a write outside both runs
  the affected effects before it returns; inside either, they wait in the
  queue, each at most once. Reading a memo from outside any computation raises
  `executionDepth` for its whole dependency check, then flushes once, so
  effects queued by a memo that writes a signal during the check never run in
  the middle of it. Event handlers are not batched automatically: each write in
  a handler flushes on its own.
- **Waiting effects run oldest first**, by an id each effect gets before its
  first run. The queue is a plain array while effects arrive in that order, and
  becomes a min-heap (which always hands out the smallest id) at the first
  out-of-order arrival, so in the common case adding and removing an effect
  each take one step. An effect is always older than anything its runs create,
  so a region's controlling effect runs before the bindings in its branches and
  rows, and can dispose them first. The order in which effects subscribed
  cannot give this: every rerun subscribes again, which moves the computation
  behind subscribers that did not rerun.
- **The runaway guard limits work; it does not detect cycles.** Each queued
  effect carries a depth, the length of the chain of effect runs that queued
  it: 1 for a write made outside a flush, otherwise one more than the effect
  whose run made the write. Once an effect has run more than 1,000 times in one
  flush, it is stopped as soon as runs × depth passes 1,000,000. So at depth d
  it gets max(1,000, 1,000,000 ÷ d) runs, never fewer than the flat 1,000-run
  limit this replaced.
- **The guard counts runs × depth because either alone misjudges.** Runs alone
  would mistake a shallow fan-in for a loop: when many younger effects write a
  value that one older effect reads, oldest-first order reruns that reader once
  per writer. Depth alone would mistake a long chain of effects, each
  triggering the next, for a loop. An effect that a cycle reruns once per lap
  gets one level deeper on every run, so it is stopped after 1,000 runs. One
  that is rerun many times per lap is stopped later, and the product limits
  the work either way.
- **The guard can stop an update that would have finished.** Updates that are
  deep and wide at once can trip it: a fan-in at the end of a chain of about
  1,000 effect runs still gets only 1,000 runs. Telling that apart from a cycle
  would mean tracking which run queued which.
- **One failing effect never cuts a flush short.** Whether it throws or the
  runaway guard stops it, it is disposed (except a DOM binding, see the next
  rule) and the rest of the queue still runs. This matters because marking
  stops at a memo that is already marked: an effect dropped from the queue
  behind such a memo would never hear about later writes.
- **A DOM binding survives an error after its first run.** When its accessor
  or its DOM write throws, the binding's effect keeps its subscriptions instead
  of being disposed, and the error still propagates. An error on the first
  run, or the runaway guard, still disposes it.
- **A failed binding's next run is a full run.** Anything the failed run
  created is cleaned up, and the binding is left `dirty`. The failed run may
  have recorded newer source versions than the element shows, so the next run,
  including one the failed run queued, is a full rerun, not a dependency check.
- **A failed memo is left `errored`.** A memo whose computation or dependency
  check threw recomputes on its next read. Unlike a `dirty` memo, it still
  marks its subscribers on the next write that reaches it. That is how a
  surviving binding learns that the data recovered.
- **A failed binding wakes only for writes that still reach it.** Inputs the
  failed run never reached may not wake it: a full rerun tracks only what it
  read before the throw, and a memo that a failed dependency check skipped
  stays marked, so marking stops there. The failing computation stays
  subscribed to the values it failed on, so a write that fixes the graph's data
  always reaches the binding. A failure caused by state outside the graph is
  retried only on a write that still reaches it.
- **A circular write marks everything else before it throws.** When a write
  reaches a memo that is running, the new value stays, every other subscriber
  is marked, and only then does the write throw
  `Circular reactive update detected.` So code that catches the error leaves no
  other subscriber stale. The running memo itself is not marked: if its own
  code catches the error, it caches a value computed from the input it read
  before the write.
- **DOM calls that can run custom element callbacks run untracked and with no
  owner**, like an `on()` handler. These are binding writes; inserting, moving,
  and removing region nodes; and `mount()` clearing its container. Reads made
  during such a call never become dependencies, and an owner that an element
  creates in such a callback belongs to the element, never to the binding,
  region, or effect whose rerun would dispose it.
- **`root()`, `enhance()`, and `mount()` run their callbacks untracked.** A
  read inside them never subscribes the effect or memo that created the root.
  If it did, every change to that value would rerun that computation, which
  disposes and rebuilds the root.
- **Branch and row owners are children of the region's owner, not of its
  controlling effect**, so they survive that effect's reruns. The region's
  owner is the one that was current when `when()` or `each()` was called.
- **`each()` calls `render` once per key.** The key is a row's identity; a row
  updates through the signals it reads, not by calling `render` again. When the
  list changes, `each()` keeps the rows that form a longest increasing
  subsequence of their old positions (the largest set already in the right
  order) and moves only the others. It makes every move only after all new
  rows have rendered, so if a `render` call throws, the rows already on the
  page stay where they were.
- **Island async work checks its token.** A result from a generation that is
  no longer current is discarded and cleaned up. Failures of scheduled
  activation go to `onError`; a direct `hydrate()` call rejects instead.

## Trusted Types and HTML Sinks

A sink is a DOM API that turns a string into HTML, or into code the page runs.
domjuggler's own code uses none: `text()` writes `textContent`, `when()` and
`each()` insert real nodes between their comment markers, and the islands
runtime leaves module loading to your `resolve` function instead of adding
scripts. Nothing assigns an HTML string, calls `eval` or `new Function`, or
adds a `<script>` element. A source check across the repo
(`npm run check:sinks`) enforces this.

So a site can turn on the Trusted Types CSP
(`require-trusted-types-for 'script'`) and domjuggler keeps working: on its
own, the library never passes a plain string to a DOM API that Trusted Types
guards. Two limits:

- If an island resolver uses dynamic `import()`, CSP `script-src` controls
  that module load, not Trusted Types.
- The guarantee covers only what the library does on its own. `attr()` and
  `prop()` write whatever you bind, and `text()` on a `<script>` element writes
  its code. If you bind a plain string to a guarded API that way, the browser
  throws from inside the binding write. That is the policy blocking it, as
  designed, not a domjuggler bug. Trusted Types guards script URLs, such as a
  `<script>` element's `src` (`TrustedScriptURL`), but not URL attributes in
  general, such as a link's `href`, so check untrusted URLs yourself. See
  [SECURITY.md](../SECURITY.md) for what your code must do.

## Testing Shape

Unit tests run in Node and cover the reactive graph and the public exports;
browser tests cover the DOM and islands layers in Chromium, Firefox, and
WebKit. `npm run check` is the single gate, run by CI and by `prepublishOnly`.
[CONTRIBUTING.md](../CONTRIBUTING.md#key-commands) lists the commands, and the
scripts in `scripts/` explain their checks in header comments.
