# Core Reactivity

The `core` entry point is DOM-agnostic. It provides the reactive graph and
cleanup ownership model used by the DOM and islands layers.

```js verify
import {
  batch,
  effect,
  memo,
  onCleanup,
  root,
  signal,
  untrack,
} from "domjuggler/core";
```

## `signal(initial)`

Creates reactive state.

```js
const [count, setCount] = signal(0);

count(); // 0
setCount(1);
setCount((value) => value + 1);
```

Behavior:

- reading inside an effect or memo tracks a dependency
- setting the same value by `Object.is` does not notify subscribers
- the setter calls any function it is handed as the updater, so a signal that
  holds a function stores a new one by returning it from an updater — the same
  rule `prop()` applies. TypeScript rejects a bare function only when it cannot
  also be an updater, so always wrap:

```js
const [handler, setHandler] = signal(() => "first");

setHandler(() => () => "next");
```

The setter returns what it stored, so an arrow that ends in that call returns
the function as well — and an effect body, an `enhance()`/`mount()` setup, or
an island `init()` treats a returned function as its cleanup. Use braces there
(`effect(() => { setHandler(() => next); })`), or derive the function with
`memo()`.

### Objects and arrays need a new reference

`Object.is` compares references, not contents. Mutating an object or array in
place leaves the reference identical, so nothing downstream is notified — and
setting that same value back changes nothing either. Store a replacement:

```js verify
import { signal } from "domjuggler/core";

const [items, setItems] = signal(["a"]);

items().push("b"); // mutation: no notification
setItems(items()); // same reference: still no notification

setItems((current) => [...current, "b"]); // replacement: notifies
```

The same applies one level down: to change a field on an object inside a list,
replace that object as well (`current.map((row) => (row.id === id ? { ...row,
done: true } : row))`), or `each()` will see an unchanged row. This is the usual
immutable-update style, and it is why array methods that return a new array
(`map`, `filter`, `concat`, `toSorted`) fit signals while `push`, `splice`, and
`sort` do not.

## `memo(fn)`

Creates a lazy cached computation.

```js
const [count, setCount] = signal(1);
const doubled = memo(() => count() * 2);

doubled(); // 2
setCount(2);
doubled(); // 4
```

Behavior:

- does not run until read
- caches the last value
- tracks upstream signals and memos
- avoids waking downstream subscribers when recomputed output is equal by
  `Object.is`
- after its owner is disposed, answers from its cache so cleanups can still read
  derived values during teardown; if it never computed, it has no cached value
  to return and reading it throws
- dependency collection is synchronous; an async memo only tracks reads before
  its first `await`, so use an explicit async/resource layer instead
- there is no standalone disposer: a memo created outside any owner stays
  subscribed to its sources indefinitely, so create dynamic memos inside
  `root()`, `enhance()`, or `mount()` (see
  [Lifecycle and Cleanup](./lifecycle-and-cleanup.md#standalone-memo-lifetime))

## `effect(fn)`

Creates an eager reactive side effect.

```js
const [count, setCount] = signal(0);

const stop = effect(() => {
  console.log(count());
});

setCount(1);
stop();
setCount(2);
```

Behavior:

- runs once immediately
- reruns when tracked sources change
- returns a cleanup function
- cleanups registered during the effect run execute before rerun and on disposal
- the callback may also return a cleanup function, which runs at those same
  points
- the callback must be synchronous; Promise-returning callbacks are rejected by
  the types and at runtime

```js
effect(() => {
  const id = setInterval(tick, 1000);

  onCleanup(() => {
    clearInterval(id);
  });
});
```

### Effects that throw are disposed

If an `effect()` body or one of its memo dependencies throws, the effect is torn
down: its scope is disposed and it does **not** run again. The error still
propagates to whoever triggered the run (the initial `effect()` call, or the
`signal` write that scheduled it). A throwing memo remains directly retryable;
the failed dependent effect does not recover with it.

Errors are not aggregated. One error propagates from an update, while additional
failures during flushing or cleanup — several effects or cleanups throwing
together, or a `batch()` callback and its flush both failing — can be discarded
without being reported. Which failure propagates depends on where each one
happens, so do not rely on it being the earliest. Every effect that threw is
still disposed: when an effect stops updating and no error explains it, look for
another failure in the same update.

A signal write commits before dependent effects flush. If an effect throws,
the setter propagates that error but the new value remains committed.

The runaway-update guard follows the same terminal rule. It is there to stop an
update that never settles, and it does so with a work budget rather than by
detecting cycles. Each pending effect carries a depth: the length of the chain
of effect runs that queued it. Every effect may run 1,000 times in one flush.
Past that, it runs again only while its run count times its depth stays within
1,000,000, so at depth d it gets the larger of 1,000 and 1,000,000 ÷ d runs.

- A cycle that reruns an effect once per lap takes it one level deeper on every
  run, so the effect is stopped after 1,000 runs.
- A cycle that reruns an effect many times per lap takes more runs to stop —
  about 26,000 for a reader that 2,000 writers rerun on every lap — but is
  still stopped.
- A wide, shallow update passes. A thousand effects writing one signal rerun an
  older reader of it a thousand times at depth 2, where the budget is 500,000
  runs. A long cascade passes too, since each effect in it runs once.
- An update that is both deep and wide can be rejected although it would
  settle. A reader that 1,500 writers rerun at the end of a 1,500-step cascade
  runs at a depth of about 1,500, where only the 1,000-run floor remains.

The effect that trips the guard is disposed, the effects still pending in that
flush are dropped without running, and `Reactive update depth exceeded.` is
thrown. Those other effects remain live for later writes. Keeping a wide
aggregate inside the budget depends on how its inputs are written, not on
whether it is a `memo()` — see the end of [Effect order](#effect-order).

Every reactive DOM binding (`text`, `attr`, `prop`, `classList`, `style`) runs
inside an effect, so a binding whose accessor throws stops updating permanently —
even after the underlying data recovers. A `when()` or `each()` region is driven
by an effect too, so the same holds for its `condition`, `list`, and `key`
callbacks — see [Region failures](./dom.md#region-failures). Guard inside the
computation instead of letting it throw:

```js
// Fragile: one null value disposes the binding for good.
text(label, () => data().name);

// Robust: the accessor never throws, so the binding keeps updating.
text(label, () => data()?.name ?? "");
```

## `batch(fn)`

Groups synchronous writes and flushes effects after the outermost batch exits.

```js
batch(() => {
  setFirstName("Ada");
  setLastName("Lovelace");
});
```

The batch ends when the callback returns. Do not pass an async callback: writes
after an `await` are outside the batch.

### Update timing

Outside `batch()`, each signal write flushes its dependent effects
synchronously — they finish before the next statement runs:

```js
setCount(1); // effects depending on count run here…
console.log("after"); // …so this logs after they completed
```

Writes made inside a running effect (or any tracked computation) are queued
and deduplicated instead, and flush once the outermost run completes. Wrap
multi-write event handlers in `batch()` to coalesce their flushes into one —
domjuggler does not auto-batch event handlers the way some frameworks do.

### Effect order

When several effects are pending, they run in the order they were created, not
the order they were notified. An effect always exists before anything its own
runs create, so an outer effect runs before the effects nested inside it. That
is what lets a `when()` or `each()` region remove a branch or row before the
branch's own bindings can react to the state that removed it. Effects queued
while a flush is running take their place in the same order.

That guarantee covers guards computed from signals and memos, which are read on
demand. A guard fed by an effect that writes another signal changes only when
that effect runs, which can be after the bindings it guards — derive guards
with `memo()` or a plain accessor instead.

Creation order has a cost when effects write signals. An effect queued again
during a flush does not wait behind the younger effects still pending, so when
many effects each write a signal that an older effect reads, that effect reruns
after every one of them: a thousand rows adding to a total rerun the total's
reader a thousand times, not once. The result is the same; the work is not, and
deep enough in a chain of effect runs it can exceed the
[runaway-update budget](#effects-that-throw-are-disposed).

Turning the total into a `memo()` does not fix that on its own. A memo is
recomputed when it is read, and the older reader reads it after each of those
writes, so separate effects writing its inputs during a flush still rerun the
reader once per write. The reader runs once only when nothing runs between the
writes, so:

- derive the aggregate from the signals the update itself writes — for a
  select-all, a `memo()` or plain accessor over the rows' `checked` signals —
  rather than from signals that per-row effects write
- make those writes inside one `batch()`; a plain event handler flushes after
  each write, which reruns the reader every time

## `untrack(fn)`

Reads reactive values without subscribing the current computation to them.

```js
effect(() => {
  const tracked = count();
  const snapshot = untrack(() => expensiveDebugValue());

  console.log(tracked, snapshot);
});
```

`untrack()` does not change owner context. Cleanup registration still belongs to
the surrounding owner. Its no-tracking window ends when the callback returns,
so reads after an `await` are not covered.

## `root(fn)`

Creates a lifecycle boundary outside DOM helpers.

```js
const cleanup = root((dispose) => {
  effect(() => {
    console.log(count());
  });

  const id = setInterval(tick, 1000);
  onCleanup(() => clearInterval(id));

  return dispose;
});

cleanup();
```

Use `root()` for work whose lifetime is not one element's, such as a login
session or a feature a click switches on; work tied to an element belongs in
its `enhance()` or `mount()` (see [Where `root()` fits](./dom.md#where-root-fits)).
The setup callback is synchronous; Promise-returning callbacks are
rejected because owner context cannot cross an `await`. Calling `dispose` closes
the owner immediately; creating a nested root, effect, memo, or cleanup afterward
throws rather than leaving detached work behind.

The one exception is a teardown returned by an effect run already in progress.
If an effect returns a cleanup but its owner closes before that cleanup can be
registered, it runs immediately — there is no live scope to attach it to, and
dropping it would leak whatever the body set up. Registering work explicitly
after disposal still throws.

## `onCleanup(cleanup)`

Registers cleanup with the current owner.

```js
root((dispose) => {
  const unsubscribe = subscribeToSomething();
  onCleanup(unsubscribe);

  return dispose;
});
```

If there is no current owner, `onCleanup()` does nothing. For standalone code,
keep and call the cleanup yourself.

Cleanup callbacks run without dependency tracking and without a current owner.
A signal read during teardown therefore cannot subscribe the effect or memo
that happened to trigger it, and an `onCleanup()` call made from inside another
cleanup follows the ownerless rule above and does nothing.

## Guarantees

- effect cleanup runs before rerun and on disposal
- root disposal tears down child effects and nested roots
- cleanup order is last-in, first-out within an owner
- cleanup functions returned by public APIs are safe to call more than once

Read next:

- [DOM Guide](./dom.md)
- [Lifecycle and Cleanup](./lifecycle-and-cleanup.md)
