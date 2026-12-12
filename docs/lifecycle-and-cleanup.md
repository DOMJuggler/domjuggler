# Lifecycle and Cleanup

This guide explains how to use `domjuggler` without leaving reactive effects,
event listeners, timers, or island instances alive after their DOM is gone.

Read this after [Getting Started](./getting-started.md) and before building
larger widgets.

## Golden Rules

1. `effect()`, the DOM bindings, `on()`, `when()`, `each()`, `enhance()`, and
   `mount()` each return a cleanup function that stops what they started.
   Inside an `enhance()`, `mount()`, or `root()` callback you can ignore it:
   that scope stops what is created in it (rule 3). Anywhere else, such as
   top-level code, keep the cleanup and call it yourself. Event handlers and
   timers count as "anywhere else" even when they were set up inside a
   callback, because they run after it has finished. `root()` returns whatever
   its callback returns, so return `dispose` from the callback and keep that.
   [Root Without DOM](#root-without-dom) shows both cases.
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

Rules 1 and 3 side by side:

```js
const [count, setCount] = signal(0);

// Top-level code: keep the cleanup and call it yourself.
const stop = effect(() => console.log(count()));
stop(); // the effect stops

// Inside enhance(): one cleanup stops everything created in the callback.
const app = document.querySelector("#app");
const cleanup = enhance(app, () => {
  effect(() => console.log(count()));
  on(app.querySelector("button"), "click", () => setCount((n) => n + 1));
});
cleanup(); // stops the effect and removes the listener
```

## Ownership And Tracking Are Synchronous

Owner and dependency-tracking context exists only while a callback is on the
synchronous call stack. It is restored as soon as that callback returns; a
JavaScript promise does not carry the context across `await`.

For that reason, `effect()` and `root()` callbacks, `enhance()` and `mount()`
setups, and `when()`/`each()` builders reject Promise-returning callbacks.
Direct async callbacks are rejected by TypeScript, and the runtime throws a
`TypeError` when JavaScript or a `() => void` type hides the promise. Work
created synchronously before the promise is returned is disposed before the
error propagates. The guard cannot cancel an async function that has already
started, so do not use it as async cancellation.

The runtime does not check a `when()` condition or an `each()` list or key for
a promise. One there counts as a true condition, an empty list, or a key that
is new on every update. Keep those functions synchronous too, and let async
work write a signal they read.

Without this boundary:

- signal reads after `await` are not dependencies of an effect or memo;
- `onCleanup()` after `await` has no active owner and does nothing;
- bindings or effects created after `await` are not owned by the setup scope;
- a promised cleanup cannot be used as an effect or DOM setup cleanup.

An ownerless `onCleanup()` — after an `await`, inside an event or timer
callback, or directly in an island's `init()` — is a **silent** no-op
**by design**, in every build. domjuggler ships no development-only warnings
because no low-complexity mechanism delivers them to the no-bundler audience
at zero production cost, so this is the one ownership misuse the runtime does
not report. Register cleanups synchronously in the setup, as shown below.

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

Custom element callbacks that domjuggler's own DOM work runs have no owner
either, even though they run synchronously: a setter or
`attributeChangedCallback` run by a binding's write, and the `connectedCallback`
and `disconnectedCallback` run as `when()` or `each()` adds, moves, or removes
the element, or as `mount()` clears it out. So a scope the element starts there
is always its own, whatever rendered the element: start it in
`connectedCallback` and stop it in `disconnectedCallback`.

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

`memo()` returns only an accessor, with no cleanup of its own. Created inside
a scope (`root()`, `enhance()`, `mount()`, an effect, or a `when()` / `each()`
branch), it is released when that scope is cleaned up. Created **outside** any
scope, it stays alive as long as the signals it reads.

That makes two usage shapes:

- **Created once for the page:** fine outside a scope. The memo lives as long
  as its signals, and they live as long as the page.
- **Created again and again** (per click, per row, per view): create it inside
  a scope. Outside one, every new memo stays alive as long as its long-lived
  signals, so the pile grows with every repetition.

```js
// price and quantity live as long as the page.
const [price, setPrice] = signal(10);
const [quantity, setQuantity] = signal(2);

// Fine: one memo, created once for the page.
const total = memo(() => price() * quantity());

// Leak: if this runs every time a view opens, each call adds a memo that
// price and quantity keep alive for good. memo() returns no cleanup, so
// nothing can release it.
function makeTotal() {
  return memo(() => price() * quantity());
}

// Fixed: create it inside the view's enhance(); the cleanup releases it.
const view = document.querySelector("#summary");
const cleanup = enhance(view, () => {
  const viewTotal = memo(() => price() * quantity());
  text(view, viewTotal);
});
cleanup(); // when the view closes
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

// #demo is the existing element you pass in.
const cleanup = enhance(demo, () => {
  const button = demo.querySelector("button"); // <button>
  const panel = demo.querySelector(".panel"); // .panel element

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

const cleanup = mount(app, () => {
  const button = document.createElement("button");
  const label = document.createElement("span");

  button.append("Count: ", label);
  app.append(button);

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

`when()` and `each()` manage the DOM between two comment markers, and every
`when()` branch and `each()` row gets its own scope. So:

- Swapping a `when()` branch or removing an `each()` row cleans up just that
  branch or row: its effects, bindings, listeners, `onCleanup()` work, and DOM.
- Inside `enhance()`, `mount()`, or `root()`, the whole region is cleaned up
  with that scope, so you don't need its cleanup. Outside a scope, keep the
  cleanup `when()` / `each()` returns and call it before removing the parent.
- If one branch's or row's cleanup throws, the others are still cleaned up,
  and the first error is thrown afterward.

An error inside a region stops it for good; see
[Region failures](./dom.md#region-failures) for what each kind of error leaves
on the page. The rest of their behavior is in the DOM guide's
[`when()`](./dom.md#whenparent-condition-render-fallback-options) and
[`each()`](./dom.md#eachparent-list-key-render-options) sections.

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

const cleanup = enhance(list, () => {
  each(
    list, // parent the rows are written into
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
const cleanup = enhance(document.querySelector("#toolbar"), (toolbar) => {
  on(toolbar, "click", (event) => {
    // event.target is an EventTarget — narrow it before using Element APIs.
    const target = event.target;

    if (!(target instanceof Element)) {
      return;
    }

    const button = target.closest("button[data-action]");

    if (!(button instanceof HTMLElement) || !toolbar.contains(button)) {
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

Work that a click starts is the other common case. A click handler runs later,
after `enhance()` has finished, so anything it creates has no owner, even when
the handler was registered inside `enhance()`. Give that work its own `root()`
and keep the `dispose` it hands back. Here a Start button turns on live updates
for an inbox, and a Stop button turns them off:

```html
<section id="inbox">
  <p>Unread: <span data-count>0</span></p>
  <button data-start>Start live updates</button>
  <button data-stop>Stop</button>
</section>
```

```js
const inbox = document.querySelector("#inbox");
const [unread, setUnread] = signal(0);

const cleanup = enhance(inbox, () => {
  const count = inbox.querySelector("[data-count]");
  let stopLive = () => {}; // nothing is running yet

  on(inbox.querySelector("[data-start]"), "click", () => {
    stopLive(); // already running? stop that run first
    stopLive = root((dispose) => {
      // Pretend a new message arrives every 5 seconds.
      const id = setInterval(() => setUnread((n) => n + 1), 5000);
      onCleanup(() => clearInterval(id));
      text(count, unread);
      return dispose;
    });
  });

  on(inbox.querySelector("[data-stop]"), "click", () => stopLive());
  onCleanup(() => stopLive()); // cleaning up the inbox stops it too
});
```

`stopLive` always holds the stop function of the run in progress, so one call
ends it, whether the user clicks Stop, clicks Start again, or the inbox is
cleaned up.

If a click starts only one effect, keep that effect's cleanup instead. Use
`root()` when a click starts several things, like the timer and the binding
here, or a `memo()`, which has no cleanup of its own.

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

  return mount(el, () => {
    const button = document.createElement("button");
    const label = document.createElement("span");

    button.append("Count: ", label);
    el.append(button);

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

Skipping the cleanup throws no error. The removed DOM stays in memory as long
as page-level state it was bound to, and every write still updates it. Each
swap adds another copy;
[Re-enhance Replaced HTML](./recipes.md#re-enhance-replaced-html) shows the
swap pattern.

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

## A Throwing Accessor Skips The Update

A reactive binding whose accessor throws on an update is not torn down: the
error surfaces from the write that triggered it, the element keeps its last
value, and the binding runs again on the next change. Only a binding that throws
on its first run is disposed, and then the call itself throws. Guard inside the
accessor (`() => data()?.name ?? ""`) to keep the error out of your writes. See
[Effects that throw are disposed](./core.md#effects-that-throw-are-disposed) in
the Core guide for how bindings differ from effects and regions.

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
