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
- function-valued signals use the wrapper convention:

```js
const [handler, setHandler] = signal(() => "first");

setHandler(() => () => "next");
```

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

The runaway-update depth guard follows the same terminal rule: the effect that
exceeds the per-flush limit is disposed, the effects still pending in that flush
are dropped without running, and the error is thrown. Those other effects remain
live for later writes.

Every reactive DOM binding (`text`, `attr`, `prop`, `classList`, `style`) runs
inside an effect, so a binding whose accessor throws stops updating permanently —
even after the underlying data recovers. Guard inside the computation instead of
letting it throw:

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

Use `root()` when you need owner-managed cleanup without `enhance()` or
`mount()`. The setup callback is synchronous; Promise-returning callbacks are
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
