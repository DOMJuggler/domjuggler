# Core Reactivity

The `core` entry point is DOM-agnostic. It provides the reactive graph and
cleanup ownership model used by the DOM and islands layers.

```js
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
- reading after its owner is disposed returns the last cached value; it throws
  only if the memo was disposed before it ever computed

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

```js
effect(() => {
  const id = setInterval(tick, 1000);

  onCleanup(() => {
    clearInterval(id);
  });
});
```

### Effects that throw are disposed

If an `effect()` body throws, the effect is torn down: its scope is disposed and
it does **not** run again. The error still propagates to whoever triggered the
run (the initial `effect()` call, or the `signal` write that scheduled it).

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
the surrounding owner.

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
`mount()`.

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

## Guarantees

- effect cleanup runs before rerun and on disposal
- root disposal tears down child effects and nested roots
- cleanup order is last-in, first-out within an owner
- cleanup functions returned by public APIs are safe to call more than once

Read next:

- [DOM Guide](./dom.md)
- [Lifecycle and Cleanup](./lifecycle-and-cleanup.md)
