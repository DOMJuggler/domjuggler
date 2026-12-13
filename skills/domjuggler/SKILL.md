---
name: domjuggler
description: Writes, fixes, and reviews code that uses domjuggler, a small browser reactivity runtime (signal, memo, effect, batch, root, onCleanup, untrack, enhance, mount, text, attr, prop, classList, style, on, when, each, createIslandRuntime). Use it whenever code imports domjuggler, or the task is to add behavior to server-rendered HTML, hydrate islands, or render a client-owned view with it. Covers which entry point fits, the signatures that differ from Solid, lit, Svelte, Astro, and Preact, the mistakes that compile but fail silently, and canonical patterns.
license: MIT
---

# domjuggler

domjuggler is likely newer than your training data. Several of its names also
exist in Solid, lit, Svelte, Astro, and Preact with different signatures, and
the wrong habit often compiles and then fails without an error. Write
domjuggler code from this guide, the shipped types (`dist/*.d.ts`), and the
[API reference](https://github.com/domjuggler/domjuggler/blob/main/docs/api.md),
not from memory of those libraries.

## What it is

- Fine-grained reactivity bound directly to real DOM nodes: no virtual DOM, no
  components, no JSX or templates, no compiler.
- The server (any backend or static site generator) renders the HTML, and
  domjuggler adds behavior to it. It does not render on the server.
- No router, store, or async resource layer, and every reactive callback is
  synchronous.

## Imports

- With a bundler, import from `domjuggler`, or from one layer:
  `domjuggler/core`, `domjuggler/dom`, `domjuggler/islands`.
- Without a bundler, use one pinned URL for every name: either
  `https://esm.sh/domjuggler@0.1.0`, or the single-file build
  `dist/standalone/domjuggler.js`, copied into the site or loaded from
  `https://cdn.jsdelivr.net/npm/domjuggler@0.1.0/dist/standalone/domjuggler.js`.
  An import map lets page code keep the bare `"domjuggler"` specifier.
- Two different URLs load two reactive graphs that do not see each other's
  signals, so every module on a page imports from the same URL.
- Load page code with `<script type="module">` and serve it over HTTP(S):
  module scripts do not run from `file://`.

## Choose the entry point

| The DOM | Use |
| --- | --- |
| already exists (server-rendered) and stays | `enhance(root, setup)`, which keeps the children |
| is built by your script | `mount(root, setup)`, which clears the container first |
| should activate later (`idle`, `visible`, `media`) | islands: `createIslandRuntime({ resolve })`, then `scan()` |
| does not exist; the work follows a session or a toggle | `root((dispose) => …)`, returning `dispose` |

`enhance()` and `mount()` call `setup` with the container and return a
cleanup. Work created inside `setup` is owned by the scope they create.
`root()` returns whatever its callback returns instead, so return `dispose`
from it to keep a handle; see [Work without a container](#work-without-a-container).

## Habits that break here

| Habit (from) | In domjuggler | Caught by |
| --- | --- | --- |
| `count.value` (Preact), `count.set(v)` (Angular) | `const [count, setCount] = signal(0)`; read `count()`, write `setCount(1)` or `setCount((n) => n + 1)` | tsc |
| list item as a plain value (Solid `<For>`) | `each()` calls `render(item, index, key)` with accessors, so read `item().name`; only the `key` callback gets the plain item | nothing: `item.name` is the accessor function's own name, `""` |
| `text(el, count())` | pass the accessor: `text(el, count)` or `text(el, () => …)` | nothing: the text never updates |
| `mount()` over server-rendered HTML (Svelte 5 `mount`) | `mount()` clears the container; bind existing HTML with `enhance()` | nothing: the server HTML is wiped |
| `when(cond, a, b)` (lit), `<Show when>` (Solid) | `when(parent, condition, render, fallback?)`, with the parent element first | tsc |
| `repeat(items, key, template)` (lit) | `each(parent, list, key, render)` | tsc |
| `client:visible` (Astro) | `data-island="name" data-client="visible"` on the host, plus `createIslandRuntime({ resolve })` and `runtime.scan(document)` | nothing: no island activates |
| attribute directives (`x-data`, `hx-*`, `onclick="…"`) | behavior lives in module scripts; attributes are never evaluated as code | nothing: no behavior |
| removing an element stops its behavior (Alpine, Stimulus, custom elements' `disconnectedCallback`) | removal stops nothing: call the cleanup of the scope that covers the DOM before removing or replacing it | nothing: the removed DOM stays in memory and keeps updating |
| JSX, template strings, `innerHTML` | `document.createElement()` or a cloned `<template>`, and `text()` for text | nothing: an injection risk, and it throws where Trusted Types are enforced |
| async effects, resources | callbacks are synchronous; do async work in event handlers with an `AbortController` | tsc, and a `TypeError` at runtime |
| writing a signal inside `computed()` (Preact, Vue) | keep `memo()` pure: write signals, and dispose scopes, in `effect()` or an event handler | nothing: its readers may show a stale value |

When the project has TypeScript, type-check after editing: the types catch the
"tsc" rows and none of the others. In plain JavaScript the "tsc" rows fail at
runtime or silently too.

## Rules

1. **Seed state from the page, then bind.** Read server-rendered state before
   creating bindings, as in `signal(Number(label.textContent))` followed by
   `text(label, count)`: an accessor binding writes its node as soon as it is
   created. Read live properties (`value`, `checked`) rather than attributes,
   because the browser may have restored form state.
2. **Replace, never mutate.** Signals compare with `Object.is`, so
   `items().push(x)` notifies nothing. Write a new array or object, as in
   `setItems((list) => [...list, x])`, and to change one row, replace that
   row's object too.
3. **`when()` and `each()` render their own nodes.** They never adopt markup
   already in `parent`, so `each()` over server-rendered rows adds a second
   copy. Either `enhance()` the server rows in place, or let `each()` own a
   list that arrives empty. `parent` must be a stable element, not a
   `DocumentFragment`, and `each()` keys must be unique.
4. **Bind live data inside setups and builders.** `enhance()`/`mount()`
   setups, `root()` callbacks, and `when()`/`each()` builders run once and
   untracked, even inside an `effect()`, so a value read directly in them is a
   snapshot. Connect live data with `text()`, `attr()`, `prop()`,
   `classList()`, `style()`, or an `effect()`.
5. **Keep cleanups, and call them before removing DOM.** Work created while an
   `enhance()`, `mount()`, or `root()` callback runs (bindings, `on()`
   listeners, effects, regions, nested scopes) is owned and disposed with that
   scope. Outside a scope, keep the cleanup each call returns, except for
   `root()`: it returns whatever its callback returns, so return `dispose` to
   get its cleanup, and register teardown with `onCleanup()`, because a
   function returned in place of `dispose` is not run as cleanup. Before
   replacing DOM a scope covers, such as a fragment swapped in from the server
   or a route change, call that scope's cleanup. Skipping it throws nothing:
   while page-level state it was bound to lives, the removed DOM stays in
   memory and keeps updating, one more copy per swap. See
   [Re-enhance Replaced HTML](https://github.com/domjuggler/domjuggler/blob/main/docs/recipes.md#re-enhance-replaced-html).
   Cleanup stops work; it does not restore DOM.
6. **Event handlers run without an owner.** A handler runs after setup has
   returned, so an effect, memo, or binding it creates is not disposed with
   the scope, even when the handler was registered inside `enhance()`. Create
   that work in its own `root()` and release it from the scope with
   `onCleanup()`.
7. **Register what domjuggler did not create with `onCleanup()`**: timers,
   observers, sockets, an `AbortController`. Outside any owner, `onCleanup()`
   does nothing, and an island's `init()` has no owner: register inside the
   `mount()` or `enhance()` setup that `init()` returns.
8. **Keep reactive callbacks synchronous.** `effect()`, `root()`, setup,
   region builders, and island `init()` must not return a Promise. Do async
   work in event handlers: own an `AbortController` in setup, abort it in
   `onCleanup()`, and drop results that arrive after an abort.
9. **Wrap function values.** A function passed to a setter is always the
   updater, and a function passed to a binding is always an accessor, so store
   one as `setHandler(() => handler)` or `prop(node, "onSelect", () => handler)`.
10. **Check required elements and throw an error that names them.**
    `querySelector()` can return `null`, and domjuggler ships no warning for a
    missing target: an unchecked `null` fails with an opaque `TypeError` inside
    the binding, and a check that quietly returns leaves a dead widget.
11. **Use strings for ARIA states.** `attr()` removes the attribute for
    `false`, `null`, and `undefined`, so write
    `attr(button, "aria-expanded", () => String(open()))`.
12. **Treat island markup as input.** Validate `data-island` before it becomes
    an `import()`, or resolve through an allowlist, and validate `data-props`,
    which arrives as `unknown`. A `visible` host must render a box, so not
    `display: contents`. `scan()` and `hydrate()` are not owned by an enclosing
    scope: inside `enhance()`, `mount()`, or `root()`, register their release
    with `onCleanup()`.

## Patterns

### Enhance server-rendered HTML

```html
<main data-counter>
  <p>Count: <span data-count>3</span></p>
  <button type="button" data-increment>+1</button>
</main>
```

```js verify
import { enhance, on, signal, text } from "domjuggler";

const counter = document.querySelector("[data-counter]");

// A page without a counter has nothing to enhance; a counter missing a part
// is a bug, so name the part.
if (counter) {
  const cleanup = enhance(counter, () => {
    const label = counter.querySelector("[data-count]");
    const button = counter.querySelector("[data-increment]");

    if (!label || !button) {
      throw new Error(
        "[data-counter] needs [data-count] and [data-increment] inside it.",
      );
    }

    // Read the server's value before text() overwrites the node.
    const [count, setCount] = signal(Number(label.textContent));

    text(label, count);
    on(button, "click", () => setCount((n) => n + 1));
  });

  // Before removing or replacing [data-counter]: cleanup();
}
```

### Client-owned keyed list

```js verify
import { signal } from "domjuggler/core";
import { each, mount, on, text, when } from "domjuggler/dom";

const app = document.querySelector("[data-todos]");

if (app) {
  const [todos, setTodos] = signal([
    { id: 1, title: "Read the guide" },
    { id: 2, title: "Write the feature" },
  ]);

  const cleanup = mount(app, () => {
    const list = document.createElement("ul");
    app.append(list);

    each(
      list,
      todos,
      // The key callback gets the plain item...
      (todo) => todo.id,
      // ...render gets accessors, so the row stays live when its item changes.
      (todo) => {
        const row = document.createElement("li");
        const title = document.createElement("span");
        const done = document.createElement("button");

        done.type = "button";
        done.textContent = "Done";
        row.append(title, done);

        text(title, () => todo().title);
        on(done, "click", () => {
          const { id } = todo();
          setTodos((current) => current.filter((item) => item.id !== id));
        });

        return row;
      },
    );

    when(
      app,
      () => todos().length === 0,
      () => {
        const empty = document.createElement("p");
        empty.textContent = "Nothing left to do.";
        return empty;
      },
    );
  });

  // Before removing [data-todos]: cleanup();
}
```

### Island

```html
<!-- Visible before (and if) JavaScript runs. -->
<div data-island="counter" data-client="visible" data-props='{"start":10}'>
  <p>Loading…</p>
</div>
```

```js verify
import { createIslandRuntime } from "domjuggler/islands";

const runtime = createIslandRuntime({
  resolve: (name) => {
    // data-island is page markup: validate it before it becomes an import.
    if (!/^[a-z0-9-]+$/.test(name)) {
      throw new Error(`Invalid island name: ${name}`);
    }
    return import(`./islands/${name}.js`);
  },
});

const cleanup = runtime.scan(document);
```

```js verify
// islands/counter.js
import { signal } from "domjuggler/core";
import { mount, on, text } from "domjuggler/dom";

// Props arrive as unknown: validate them.
function readStart(props) {
  if (!props || typeof props !== "object") return 0;
  const start = props.start;
  return typeof start === "number" && Number.isFinite(start) ? start : 0;
}

// The runtime calls init() with the host element and its props, and keeps the
// cleanup init() returns.
export function init(element, props) {
  const [count, setCount] = signal(readStart(props));

  return mount(element, () => {
    const button = document.createElement("button");
    const label = document.createElement("span");

    button.type = "button";
    button.append("Count: ", label);
    element.append(button);

    text(label, count);
    on(button, "click", () => setCount((n) => n + 1));
  });
}
```

On Vite, keep the import specifier relative, as above, so each island gets its
own chunk, and give it the island files' extension:
`` `./islands/${name}.ts` `` for TypeScript islands, or Vite finds none and
every import fails at runtime. A static host can use an absolute `/islands/…`
path instead, and an explicit map,
`new Map([["counter", () => import("./islands/counter.js")]])`, works
everywhere.

### Work without a container

```js verify
import { effect, onCleanup, root, signal } from "domjuggler/core";

const [user] = signal({ name: "Ada" });

// root() returns whatever its callback returns: return dispose to keep a handle.
const stopSession = root((dispose) => {
  const id = setInterval(() => {
    fetch("/api/keep-alive").catch(console.error);
  }, 60_000);
  // A function returned in place of dispose would not run as cleanup.
  onCleanup(() => clearInterval(id));

  effect(() => localStorage.setItem("user", user().name));

  return dispose;
});

// On logout, one call stops the timer and the effect:
stopSession();
```

Work an event handler starts needs the same shape: its own `root()`, released
from the enclosing scope with `onCleanup()`, as
[Root Without DOM](https://github.com/domjuggler/domjuggler/blob/main/docs/lifecycle-and-cleanup.md#root-without-dom)
shows.

## Reference

- [API reference](https://github.com/domjuggler/domjuggler/blob/main/docs/api.md):
  the canonical contract for every export
- [DOM guide](https://github.com/domjuggler/domjuggler/blob/main/docs/dom.md):
  `enhance()` vs `mount()`,
  [server-rendered lists](https://github.com/domjuggler/domjuggler/blob/main/docs/dom.md#server-rendered-lists),
  and [region failures](https://github.com/domjuggler/domjuggler/blob/main/docs/dom.md#region-failures)
- [Lifecycle and cleanup](https://github.com/domjuggler/domjuggler/blob/main/docs/lifecycle-and-cleanup.md):
  who owns what, and the common leak patterns
- [Islands](https://github.com/domjuggler/domjuggler/blob/main/docs/islands.md):
  strategies, error reporting, and islands inside islands
- [Recipes](https://github.com/domjuggler/domjuggler/blob/main/docs/recipes.md):
  forms, delegated events, template cloning, and
  [cancellable async work](https://github.com/domjuggler/domjuggler/blob/main/docs/recipes.md#cancellable-async-work)
- [Browser without a bundler](https://github.com/domjuggler/domjuggler/blob/main/docs/browser-without-bundler.md):
  CDN, single-file, and import-map loading
- [TypeScript](https://github.com/domjuggler/domjuggler/blob/main/docs/typescript.md):
  typing signals, bindings, and island props
