# Lifecycle and Cleanup

This guide explains how to use `domjuggler` without leaving reactive effects,
event listeners, timers, or island instances alive after their DOM is gone.

Read this after [Getting Started](./getting-started.md) and before building
larger widgets.

## Golden Rules

1. If you call `enhance()`, `mount()`, `effect()`, a DOM binding, `on()`,
   `when()`, or `each()` outside an existing owner scope, keep the cleanup it
   returns. `root()` returns whatever its callback returns, so return `dispose`
   from the callback and keep that (see [Root Without DOM](#root-without-dom)).
2. If DOM can be removed or replaced later, keep and call the cleanup returned
   by `enhance()` or `mount()` before removing that DOM.
3. Inside `enhance()`, `mount()`, or `root()`, DOM bindings and `on()` are
   owned automatically. Nested `enhance()` / `mount()` scopes and their
   setup-returned cleanups are owned too. Islands are the exception: a
   `scan()` or `hydrate()` made inside a scope is not released with it, so
   register its release with `onCleanup()` (see the table below).
4. For timers, observers, subscriptions, sockets, or anything else the library
   did not create, register cleanup with `onCleanup()`.
5. Cleanups are safe to call more than once.
6. Cleanup stops future work. It does not restore previous DOM.

## Ownership And Tracking Are Synchronous

Owner and dependency-tracking context exists only while a callback is on the
synchronous call stack. It is restored as soon as that callback returns; a
JavaScript promise does not carry the context across `await`.

For that reason, `effect()`, `root()`, `enhance()`, and `mount()` reject
Promise-returning callbacks. Direct async callbacks are rejected by TypeScript,
and the runtime throws a `TypeError` when JavaScript or a `() => void` type
hides the promise. Work created synchronously before the promise is returned is
disposed before the error propagates. The guard cannot cancel an async function
that has already started, so do not use it as async cancellation.

Without this boundary:

- signal reads after `await` are not dependencies of an effect or memo;
- `onCleanup()` after `await` has no active owner and does nothing;
- bindings or effects created after `await` are not owned by the setup scope;
- a promised cleanup cannot be used as an effect or DOM setup cleanup.

An ownerless `onCleanup()` — after an `await`, or inside an event or timer
callback — is a **silent** no-op **by design**, in every build. domjuggler
ships no development-only warnings because no low-complexity mechanism
delivers them to the no-bundler audience at zero production cost, so this is
the one ownership misuse the runtime does not report. Register cleanups
synchronously in the setup, as shown below.

User cleanup callbacks invoked by domjuggler are teardown boundaries: while one
runs, domjuggler clears both dependency-tracking and owner context. Signal reads
in a cleanup cannot become dependencies of the effect or memo that triggered
teardown, and a nested `onCleanup()` has no owner and is silently dropped. Set
up nested resources and register their cleanup before teardown begins, or
manage them explicitly from the callback. This includes cleanup returned by an
island `init()`.

`memo()`, `batch()`, and `untrack()` also have synchronous tracking or
scheduling windows. Avoid async callbacks there: only work before the first
`await` is memo-tracked, batched, or untracked.

Event and timer callbacks run later and therefore do not inherit the owner that
existed when they were registered. An async event handler is fine, but resources
it creates need explicit cancellation owned by the synchronous setup:

```js
const cleanup = enhance(form, () => {
  let request = null;

  onCleanup(() => request?.abort());

  on(form, "submit", async (event) => {
    event.preventDefault();
    request?.abort();
    request = new AbortController();

    try {
      await saveForm({ signal: request.signal });
    } catch (error) {
      // Aborting is what disposal and the next submit are *for*, so the
      // AbortError it raises is expected and swallowed here.
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }

      console.error(error);
    }
  });
});
```

Nothing observes the promise an async listener returns, so the listener has to
handle its own rejections — including the `AbortError` the cleanup above
deliberately causes. Leaving it uncaught turns every disposal into an unhandled
rejection. [Cancellable Async Work](recipes.md#cancellable-async-work) shows the
same shape with stale-result guards and a status message.

Reactive work a handler starts — an effect, a memo, a binding — has no owner
for the same reason, so disposing the enclosing scope does not reach it. Give
it its own `root()`, as [Root Without DOM](#root-without-dom) shows.

Island `init()` is synchronous too. The runtime owns the cleanup it returns;
start cancellable async work inside a synchronous `mount()` / `enhance()` scope
so disposal can abort it immediately. Module `resolve()` remains asynchronous,
and token guards prevent a stale resolved module from initializing a disposed
generation.

## Who Owns Cleanup?

| Work | Inside `enhance()` / `mount()` / `root()` | Outside an owner scope |
| --- | --- | --- |
| `enhance()` / `mount()` | scope and setup-returned cleanup are owned | keep returned cleanup |
| `text(node, accessor)` | scope owns it | keep returned cleanup |
| `attr(node, name, accessor)` | scope owns it | keep returned cleanup |
| `prop(node, name, accessor)` | scope owns it | keep returned cleanup |
| `classList(node, accessor)` | scope owns it | keep returned cleanup |
| `style(node, accessor)` | scope owns it | keep returned cleanup |
| `on(node, type, handler)` | scope owns it | keep returned cleanup |
| `effect(fn)` | scope owns it | keep returned cleanup |
| `memo(fn)` | scope owns it (unsubscribed on dispose) | stays subscribed — see below |
| `when(parent, condition, render)` | scope owns it | keep returned cleanup |
| `each(parent, list, key, render)` | scope owns it | keep returned cleanup |
| `setInterval`, observers, external subscriptions | use `onCleanup()` | clean up yourself |
| `runtime.scan(root)` | **not owned**: `onCleanup(runtime.scan(root))` | keep returned cleanup |
| `runtime.hydrate(element)` | **not owned**: `onCleanup(() => runtime.dispose(element))` | call `runtime.dispose(element)` |
| island `init()` | return cleanup from `init()` | runtime calls returned cleanup |

Static DOM writes such as `text(label, "Ready")` return a no-op cleanup.
You can ignore it.

### Standalone Memo Lifetime

`memo()` returns only an accessor — there is no standalone disposer. Created
inside an owner (`root()`, `enhance()`, `mount()`, an effect, a region
branch), the memo is unsubscribed from its sources when that owner disposes.
Created **outside** any owner, it stays subscribed to its sources for as long
as they live.

That makes two usage shapes:

- **Module- or page-lifetime memos** — a memo defined at module scope over
  module-scope signals is fine outside an owner: everything shares the page's
  lifetime anyway.
- **Dynamic memos** — a memo created per interaction, per row, or per view
  must be created inside an owner scope. Outside one, each creation adds a
  permanent subscription to its (long-lived) sources: a leak that grows with
  every repetition.

```js
// Fine: page-lifetime derived state.
const total = memo(() => price() * quantity());

// Leak: a new permanent subscription on every call.
function makeRowTotal(row) {
  return memo(() => row.price() * row.quantity());
}

// Fixed: the surrounding scope owns and disposes it.
enhance(rowEl, () => {
  const rowTotal = memo(() => row.price() * row.quantity());
  text(rowEl, rowTotal);
});
```

## Enhance Existing HTML

Use `enhance()` when the HTML already exists and should stay visible.

```js verify
import { signal } from "domjuggler/core";
import { attr, classList, enhance, on, prop, style, text } from "domjuggler/dom";

const [open, setOpen] = signal(false);
const [saving] = signal(false);

const demo = document.querySelector("#demo");

if (!demo) {
  throw new Error("Expected the #demo element.");
}

// #demo is the existing element you pass in; root is that same element.
const cleanup = enhance(demo, (root) => {
  const button = root.querySelector("button"); // <button>
  const panel = root.querySelector(".panel"); // .panel element

  // style() and the `hidden` property both need more than the bare Element
  // querySelector() returns, so narrow the panel.
  if (!button || !(panel instanceof HTMLElement)) {
    throw new Error("#demo needs a <button> and an HTML .panel inside it.");
  }

  text(button, () => (open() ? "Close" : "Open"));
  attr(button, "aria-expanded", () => (open() ? "true" : "false"));
  prop(button, "disabled", saving);
  // Visibility is what makes the announced state true; the class and the
  // custom property are hooks for your own CSS.
  prop(panel, "hidden", () => !open());
  classList(panel, () => ({ "is-open": open() }));
  style(panel, () => ({ "--opacity": open() ? 1 : 0 }));

  on(button, "click", () => setOpen((value) => !value));
});

// Later, before removing or replacing #demo:
cleanup();
```

Inside the `enhance()` callback, the bindings and listener are registered with
the enhancement scope. You do not need to return each cleanup manually.

An `enhance()` or `mount()` created synchronously inside another owner becomes
a child scope. Disposing the enclosing scope disposes that child and any cleanup
returned directly by its setup. You may still keep the nested handle when the
child needs to be disposed earlier; calling it before or after parent disposal
remains safe and does not run setup cleanup twice.

## Mount Owned DOM

Use `mount()` when JavaScript owns the container contents.

```js verify
import { signal } from "domjuggler/core";
import { mount, on, text } from "domjuggler/dom";

const [count, setCount] = signal(0);

const app = document.querySelector("#app");

if (!app) {
  throw new Error("Expected the #app container.");
}

const cleanup = mount(app, (root) => {
  const button = document.createElement("button");
  const label = document.createElement("span");

  button.append("Count: ", label);
  root.append(button);

  text(label, count);
  on(button, "click", () => setCount((n) => n + 1));
});

// Later, before removing or replacing #app:
cleanup();
```

`mount()` clears existing children before setup. If setup throws, `mount()` does
not restore those children. Calling its cleanup disposes the mounted scope
without clearing the container or restoring old DOM. DOM appended directly by
setup stays in place and inert; remove or replace it separately when the
application no longer needs it. Owned `when()` / `each()` regions remove their
content and anchors on disposal.

## Standalone Bindings

When a binding is created outside `enhance()`, `mount()`, or `root()`, keep its
cleanup.

Given existing `label` and `button` nodes (and a `count` signal plus an
`increment` handler):

```js
const stopText = text(label, count); // (node, value)
const stopClick = on(button, "click", increment);

// Later:
stopText();
stopClick();
```

This is useful for small scripts, tests, or integration code that already has
its own lifecycle.

## Conditional and List Regions

`when()` and `each()` own a slice of the DOM between comment anchors, and each
active branch or list row runs inside its own owner scope.

- swapping a `when()` branch disposes the previous branch's effects, cleanups,
  and DOM before the next branch renders, and before any of that branch's own
  bindings can react to the change that removed it
- if an incoming branch or row throws during a reactive update, its partial
  scope is disposed and structural reconciliation stops; `when()` remains empty,
  while `each()` keeps its previously committed rows and their bindings alive.
  Dispose and recreate the region before retrying
- any other error that escapes a region's update stops it the same way — a
  duplicate key, a throwing `condition`, `list`, or `key` callback, a throwing
  outgoing cleanup. It surfaces once; later writes are then ignored without
  another error (see [Region failures](./dom.md#region-failures))
- if a later `when()` condition, render, fallback, or outgoing branch cleanup
  calls the region's own cleanup, the current swap stops, any in-progress scope
  is rolled back, and the disposed region stays empty
- removing an `each()` item disposes that row's scope; cleanup registered inside
  a row (timers, `onCleanup()`, listeners) runs when that row is removed, not
  only when the whole list is disposed
- inside `enhance()`, `mount()`, or `root()`, the whole region — anchors,
  controlling effect, and any active branch or rows — is torn down when the
  surrounding scope disposes, so you do not need to call the region cleanup;
  that owner path runs the same idempotent teardown, so calling the region
  cleanup later is a no-op
- outside a scope, keep the cleanup returned by `when()` / `each()` and call it
  before removing the parent
- teardown is best-effort: if a branch or row cleanup throws, the remaining
  scopes are still disposed and the anchors are still removed, and the first
  error is rethrown afterward

```html
<ul data-todos></ul>
```

```js verify
import { signal } from "domjuggler/core";
import { each, enhance, text } from "domjuggler/dom";

const list = document.querySelector("[data-todos]"); // the <ul> you pass in
const [items] = signal([{ id: 1, label: "First" }]);

if (!list) {
  throw new Error("Expected the todo list.");
}

const cleanup = enhance(list, (scope) => {
  each(
    scope, // parent the rows are written into
    items, // the list (signal)
    (item) => item.id, // key
    (item) => {
      const li = document.createElement("li"); // row node returned to each()
      text(li, () => item().label); // live same-key item
      return li;
    },
  );
});

// Later, before removing the list:
cleanup();
```

## Many Event Targets

For many similar elements, prefer event delegation. One listener is easier to
clean up than one listener per button.

```js
const cleanup = enhance(document.querySelector("#toolbar"), (root) => {
  on(root, "click", (event) => {
    // event.target is an EventTarget — narrow it before using Element APIs.
    const target = event.target;

    if (!(target instanceof Element)) {
      return;
    }

    const button = target.closest("button[data-action]");

    if (!(button instanceof HTMLElement) || !root.contains(button)) {
      return;
    }

    const action = button.dataset.action;

    if (action) {
      runAction(action);
    }
  });
});

// Later:
cleanup();
```

The delegated listener is owned by the `enhance()` scope.

## Manual Resources

Use `onCleanup()` for work that `domjuggler` did not create.

```js
import { onCleanup } from "domjuggler/core";
import { enhance } from "domjuggler/dom";

// root is whatever element you pass in (e.g. document.querySelector("#widget")).
enhance(root, () => {
  const intervalId = setInterval(tick, 1000);

  onCleanup(() => {
    clearInterval(intervalId);
  });
});
```

This same pattern applies to observers, subscriptions, sockets, and third-party
widgets.

## Root Without DOM

Use `root()` for work whose lifetime is not one element's. Work that lives and
dies with an element belongs in that element's `enhance()` or `mount()` instead;
see [Where `root()` fits](./dom.md#where-root-fits).

A login session is one such lifetime: it runs from login to logout, whatever
widgets are on the page.

```js verify
import { effect, onCleanup, root, signal } from "domjuggler/core";

const [user] = signal({ name: "Ada" });

const stopSession = root((dispose) => {
  const id = setInterval(() => {
    fetch("/api/keep-alive").catch(console.error);
  }, 60_000);
  onCleanup(() => clearInterval(id));

  effect(() => localStorage.setItem("user", user().name));

  return dispose;
});

// On logout, one call stops the timer and the effect:
stopSession();
```

`root()` returns whatever its callback returns, so returning `dispose` is what
gives you the handle. A function returned in its place is not run as cleanup;
register teardown with `onCleanup()`.

Work a click starts is the other common case. An event handler runs after setup
has returned, so it has no owner even when it was registered inside
`enhance()`: an effect, memo, or binding created there is not disposed with the
scope. Create that work in its own `root()` and release it from both the stop
control and the scope:

```js
const cleanup = enhance(panel, () => {
  let stopLive = () => {};

  on(startButton, "click", () => {
    stopLive(); // a second click restarts instead of leaking the first run
    stopLive = root((dispose) => {
      const id = setInterval(refresh, 5000);
      onCleanup(() => clearInterval(id));
      effect(() => console.log(`${unread()} unread`));
      return dispose;
    });
  });

  on(stopButton, "click", () => stopLive());
  onCleanup(() => stopLive());
});
```

A click that starts a single effect can keep that effect's returned cleanup
instead. Use `root()` once a click starts several pieces of work, or a
`memo()`, which has no disposer of its own.

## Islands

The island runtime owns cleanup returned by each island module.

```js verify
import { createIslandRuntime } from "domjuggler/islands";

const runtime = createIslandRuntime({
  resolve: (name) => {
    // data-island is markup input — validate it before it becomes an import.
    if (!/^[a-z0-9-]+$/.test(name)) {
      throw new Error(`Invalid island name: ${name}`);
    }
    return import(`./islands/${name}.js`);
  },
});

const cleanup = runtime.scan(document);

// Later, dispose islands discovered by this scan() call:
cleanup();

// Or invalidate every generation this runtime tracks:
runtime.destroy();
```

Island modules should return cleanup from `mount()` or `enhance()`. Cleanup
handles returned by `scan()` are generation-aware: an old handle
cannot dispose a later hydration of the same element.

```js verify
import { signal } from "domjuggler/core";
import { mount, on, text } from "domjuggler/dom";

function readStart(props) {
  if (!props || typeof props !== "object") return 0;
  const start = props.start;
  return typeof start === "number" && Number.isFinite(start) ? start : 0;
}

export function init(el, props) {
  const [count, setCount] = signal(readStart(props));

  return mount(el, (root) => {
    const button = document.createElement("button");
    const label = document.createElement("span");

    button.append("Count: ", label);
    root.append(button);

    text(label, count);
    on(button, "click", () => setCount((n) => n + 1));
  });
}
```

## Common Leak Patterns

### Removing DOM Without Cleanup

```js
const cleanup = enhance(root, setup);

root.remove(); // Bad if cleanup was not called first.
```

Do this instead:

```js
cleanup();
root.remove();
```

For a runnable route-level version of this pattern, see
[hybrid-navigation](../examples/hybrid-navigation/README.md): it disposes the
previous mount before rendering the next route and aborts route-scoped async
work.

### Ignoring Standalone Dynamic Cleanup

```js
text(label, count); // Bad outside a scope if label can disappear.
```

Do this instead:

```js
const stop = text(label, count);
stop();
```

### Removing Island DOM Without Disposing Its Generation

```js
// Bad: the runtime still owns this element.
routeContainer.replaceChildren();
```

Do this instead:

```js
const cleanup = runtime.scan(routeContainer);

// Later, when the route is replaced:
cleanup();
routeContainer.replaceChildren();
```

The island runtime tracks its generations strongly, so it can enumerate them in
`destroy()`. A generation you never dispose keeps its host reachable for the
runtime's lifetime, even after you remove that host from the document:
scheduling machinery can retain the host until activation or disposal, and an
active generation still holds its cleanup.

Disposal cancels the schedule, tears down the active island, and invalidates
the generation so nothing stale can initialize. A module request already in
flight is invalidated rather than aborted: the runtime removes that request's
bookkeeping once it settles, and a `resolve()` promise that never settles can
keep its captured state reachable indefinitely — behaviorally inert after
invalidation, although that state does remain reachable.

A `scan()` cleanup acts on only the generations that scan discovered;
`destroy()` acts on every current generation. An island brought up by
`hydrate(element)` has no cleanup handle of its own, so its cleanup runs
through `dispose(element)` or `destroy()` — or through a later `scan()` cleanup
that discovered the same live generation. `dispose(element)` is the only
*targeted* release for an island the runtime's selector excludes — which is the
usual reason to call `hydrate()` in the first place. `destroy()` reaches one
too, but only by tearing down every other island with it.

### Creating Timers Without `onCleanup()`

```js
enhance(root, () => {
  setInterval(tick, 1000); // Bad.
});
```

Do this instead:

```js
enhance(root, () => {
  const intervalId = setInterval(tick, 1000);
  onCleanup(() => clearInterval(intervalId));
});
```

## A Throwing Accessor Disposes Its Binding

A reactive binding runs inside an effect, and an effect whose body throws is
disposed — it does not run again, so the binding stops updating permanently even
after the data recovers. That is a teardown you did not ask for. Guard inside the
accessor (`() => data()?.name ?? ""`) so it never throws. See
[Effects that throw are disposed](./core.md#effects-that-throw-are-disposed) in
the Core guide for the full explanation.

## Cleanup Checklist

Before removing or replacing DOM, ask:

- Did this DOM come from `enhance()`? Call its cleanup.
- Did this DOM come from `mount()`? Call its cleanup.
- Did I create bindings outside a scope? Call their cleanups.
- Did I attach listeners outside a scope? Call their cleanups.
- Did I create a `when()` or `each()` region outside a scope? Call its cleanup.
- Did I create timers, observers, sockets, or third-party widgets? Register or
  call their cleanup.
- Did an island runtime scan or hydrate this DOM? Call the scan cleanup,
  `runtime.dispose(element)`, or `runtime.destroy()`.
