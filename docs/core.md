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

## `batch(fn)`

Groups synchronous writes and flushes effects after the outermost batch exits.

```js
batch(() => {
  setFirstName("Ada");
  setLastName("Lovelace");
});
```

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

## Current Guarantees

- effect cleanup runs before rerun and on disposal
- root disposal tears down child effects and nested roots
- cleanup order is last-in, first-out within an owner
- cleanup functions returned by public APIs are safe to call more than once

Read next:

- [DOM Guide](./dom.md)
- [Lifecycle and Cleanup](./lifecycle-and-cleanup.md)
