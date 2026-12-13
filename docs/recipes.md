# Recipes

Common user-facing patterns, each using the public API.

## Counter In Existing HTML

```html
<section data-counter>
  <button type="button" data-dec>-1</button>
  <span data-count>0</span>
  <button type="button" data-inc>+1</button>
</section>
```

```js verify
import { signal } from "domjuggler/core";
import { enhance, on, text } from "domjuggler/dom";

const root = document.querySelector("[data-counter]");

if (root) {
  enhance(root, () => {
    const label = root.querySelector("[data-count]");
    const dec = root.querySelector("[data-dec]");
    const inc = root.querySelector("[data-inc]");

    if (!label || !dec || !inc) {
      throw new Error(
        "[data-counter] needs [data-count], [data-dec], and [data-inc] inside it.",
      );
    }

    // Start from the server-rendered count; read it before text() rewrites it.
    const [count, setCount] = signal(Number(label.textContent));

    text(label, count);
    on(dec, "click", () => setCount((value) => value - 1));
    on(inc, "click", () => setCount((value) => value + 1));
  });
}
```

## Toggle With ARIA, Class, And Style

```html
<section data-disclosure>
  <button type="button" aria-expanded="false">Open</button>
  <div class="panel" hidden style="width: 100%">Panel content</div>
</section>
```

```js verify
import { signal } from "domjuggler/core";
import { attr, classList, enhance, on, prop, style, text } from "domjuggler/dom";

const root = document.querySelector("[data-disclosure]");

if (root) {
  const [open, setOpen] = signal(false);

  enhance(root, () => {
    const button = root.querySelector("button");
    // style() and the `hidden` property both need more than the bare Element
    // querySelector() returns, so the panel is narrowed below.
    const panel = root.querySelector(".panel");

    if (!button || !(panel instanceof HTMLElement)) {
      throw new Error(
        "[data-disclosure] needs a <button> and an HTML .panel inside it.",
      );
    }

    text(button, () => (open() ? "Close" : "Open"));
    attr(button, "aria-expanded", () => (open() ? "true" : "false"));
    // Visibility is what makes the announced state true. The class and the
    // custom property are hooks for your own CSS, not a substitute for it.
    prop(panel, "hidden", () => !open());
    classList(panel, () => ({ "is-open": open() }));
    style(panel, () => ({ "--panel-opacity": open() ? 1 : 0 }));

    on(button, "click", () => setOpen((value) => !value));
  });
}
```

## Disable A Button While Saving

Use `prop()` for live disabled state.

```html
<form data-save-form>
  <button type="submit">Save</button>
</form>
```

```js verify
import { signal } from "domjuggler/core";
import { enhance, on, prop, text } from "domjuggler/dom";

async function saveForm() {
  // Your request goes here.
}

const form = document.querySelector("[data-save-form]"); // the <form> you pass in

if (form) {
  const [saving, setSaving] = signal(false);

  enhance(form, () => {
    const button = form.querySelector("button[type='submit']");

    // prop() writes an IDL property, so narrow to the concrete element type.
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error("[data-save-form] needs a submit <button> inside it.");
    }

    prop(button, "disabled", saving);
    text(button, () => (saving() ? "Saving..." : "Save"));

    on(form, "submit", async (event) => {
      event.preventDefault();
      setSaving(true);

      try {
        await saveForm();
      } catch (error) {
        // Nothing observes an async listener's promise, so a failed save
        // would otherwise surface only as an unhandled rejection.
        console.error(error);
      } finally {
        setSaving(false);
      }
    });
  });
}
```

## Many Buttons With One Listener

```html
<div data-toolbar>
  <button type="button" data-action="bold">Bold</button>
  <button type="button" data-action="italic">Italic</button>
  <button type="button" data-action="clear">Clear</button>
</div>
```

```ts verify
import { enhance, on } from "domjuggler/dom";

function runAction(action: string): void {
  console.log(action);
}

const toolbar = document.querySelector("[data-toolbar]"); // the <div> you pass in

if (toolbar) {
  enhance(toolbar, () => {
    on(toolbar, "click", (event) => {
      // event.target is an EventTarget — narrow it before reaching for
      // Element APIs. It is not always the element you attached to.
      const target = event.target;

      if (!(target instanceof Element)) {
        return;
      }

      const button = target.closest("button[data-action]"); // clicked <button>

      if (!(button instanceof HTMLElement) || !toolbar.contains(button)) {
        return;
      }

      const action = button.dataset.action;

      if (action) {
        runAction(action);
      }
    });
  });
}
```

This creates one listener instead of one listener per button.

## Standalone Binding Outside A Scope

```js verify
import { signal } from "domjuggler/core";
import { on, text } from "domjuggler/dom";

const label = document.querySelector("#count"); // node the text is written into
const button = document.querySelector("#inc"); // node the listener attaches to

if (label && button) {
  const [count, setCount] = signal(0);

  const stopText = text(label, count); // (node, value)
  const stopClick = on(button, "click", () => setCount((value) => value + 1));

  // Later:
  stopText();
  stopClick();
}
```

Outside `enhance()`, `mount()`, or `root()`, keep returned cleanups.

## Manual Timer Cleanup

```html
<div data-clock><time></time></div>
```

```js verify
import { onCleanup } from "domjuggler/core";
import { enhance, text } from "domjuggler/dom";

const clock = document.querySelector("[data-clock]"); // the <div> you pass in

if (clock) {
  enhance(clock, () => {
    const label = clock.querySelector("time"); // <time> selected from clock

    if (!label) {
      throw new Error("[data-clock] needs a <time> inside it.");
    }

    const id = setInterval(() => {
      text(label, new Date().toLocaleTimeString());
    }, 1000);

    onCleanup(() => {
      clearInterval(id);
    });
  });
}
```

Use the same pattern for observers, sockets, subscriptions, and third-party
widgets.

## Shared State Across Entry Files Or Islands

Create one module that owns the signal.

```js verify
// counter-store.js
import { signal } from "domjuggler/core";

export const [count, setCount] = signal(0);
```

Use it from multiple entries.

```js
// counter-button.js
import { mount, on, text } from "domjuggler/dom";
import { count, setCount } from "./counter-store.js";

export function init(element) {
  return mount(element, () => {
    const button = document.createElement("button");
    const label = document.createElement("span");

    button.type = "button";
    button.append("+1 (", label, ")");
    element.append(button);

    text(label, count);
    on(button, "click", () => setCount((value) => value + 1));
  });
}
```

```js
// counter-readout.js
import { mount, text } from "domjuggler/dom";
import { count } from "./counter-store.js";

export function init(element) {
  return mount(element, () => {
    const label = document.createElement("strong");

    element.append("Total: ", label);
    text(label, count);
  });
}
```

ESM module identity shares the signal. There is no separate store API.

## Re-enhance Replaced HTML

`enhance()` binds the elements its setup found. If that HTML is replaced later,
the new elements are not enhanced, and the old bindings keep running against the
removed ones. Clean up before the swap and enhance again after it:

```js verify
import { enhance } from "domjuggler/dom";

const card = document.querySelector("[data-card]");

if (card) {
  const setupCard = () => {
    // query the card's parts and bind them, as in any enhance() setup
  };

  let cleanup = enhance(card, setupCard);

  // When the card's HTML is replaced:
  cleanup(); // before the swap: stop the old bindings
  // … the new HTML goes in …
  cleanup = enhance(card, setupCard); // after the swap: bind the new elements
}
```

When another script does the swap, run the same two steps from its before- and
after-swap events (htmx and Turbo both fire them).

## Rescan Inserted Island HTML

```js
import { createIslandRuntime } from "domjuggler/islands";
import DOMPurify from "dompurify";

const islands = new Map([
  ["counter", () => import("./islands/counter.js")],
  ["lazy-panel", () => import("./islands/lazy-panel.js")],
]);

const runtime = createIslandRuntime({
  // Fetched HTML is untrusted, so resolve through an allowlist: no string
  // from the page ever becomes an import path. Sanitizing alone does not
  // cover this — DOMPurify keeps data-* attributes, so an injected
  // data-island would survive it. These results are meant to start islands,
  // so list only islands that are safe to start from them.
  resolve: (name) => {
    const load = islands.get(name);

    if (!load) {
      throw new Error(`Unknown island: ${name}`);
    }

    return load();
  },
});

const cleanupPage = runtime.scan(document);

const results = document.querySelector("#results");

// Snapshot whatever islands the server already rendered into #results. The
// page scan above activated them; this handle is what releases them when the
// first replacement removes their DOM.
let cleanupResults = runtime.scan(results);
// Counts calls, so a slower, older response cannot replace a newer one.
let latestRequest = 0;

async function replaceResults() {
  const request = ++latestRequest;
  const response = await fetch("/results");
  const html = await response.text();

  // A newer call started while this one waited, and its results win.
  if (request !== latestRequest) {
    return;
  }

  // fetch() resolves on an HTTP error too: keep the working results instead
  // of replacing them with an error page.
  if (!response.ok) {
    throw new Error(`Request failed with ${response.status}`);
  }

  // Sanitize HTML you did not author before it touches the live DOM.
  const fragment = DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true });

  // Release the previous batch before its elements leave the DOM: the runtime
  // holds hydrated elements until a scan cleanup, dispose(), or destroy()
  // lets go, so removing them alone would strand their islands. Release it
  // first, too: if an outgoing cleanup throws, nothing new has started yet.
  cleanupResults();

  // Scan the fragment, not the container. Appending it empties it, so this is
  // the only moment the inserted subtree is addressable on its own — and a
  // plain DocumentFragment is the one detached root a scanned island may
  // hydrate from before insertion.
  cleanupResults = runtime.scan(fragment);
  results.replaceChildren(fragment);
}
```

The `response.ok` check and the request counter keep an error page or an
out-of-date response from replacing islands that work.
[Cancellable Async Work](#cancellable-async-work) shows how to abort the older
request as well.

Every `scan()` handle is a snapshot of the generations *that call* discovered.
`cleanupPage()` therefore covers the islands present when the page was scanned,
not the ones a later replacement inserts, which is why the results batch needs
a handle of its own. Handles may overlap freely: once one of them releases a
generation, any other handle still holding it finds the token gone and no-ops.

Scanning the container after insertion works too, with one difference worth
knowing: hydration is deduplicated, discovery is not. An island that is already
active or scheduled is not reinitialized, but it is still collected — so a
container rescan hands back a handle covering the rows that were already there
along with the new ones. That is a reasonable way to keep one handle for the
whole container. It just cannot help the outgoing batch, which by then is
already detached.

A handle is not the only way to release an island — `dispose(element)` targets
one, `destroy()` takes down every generation in the runtime. What the handle
adds is scope: it releases one batch without disturbing the rest of the page.

The sanitizer (here [DOMPurify](https://github.com/cure53/DOMPurify)) is your
dependency, not domjuggler's. Treat both the fetched HTML and its island
markers as untrusted — see
[Treat island names and props as untrusted](./islands.md#treat-island-names-and-props-as-untrusted).

## Toggle a region with `when()`

`when()` owns the DOM between a pair of comment anchors and swaps branches as the
condition flips. The outgoing branch's scope (effects, cleanups, DOM) is disposed
on each swap.

```html
<section data-panel>
  <button id="toggle">Toggle</button>
</section>
```

```js verify
import { signal } from "domjuggler/core";
import { enhance, on, text, when } from "domjuggler/dom";

const panel = document.querySelector("[data-panel]"); // the <section> you pass in

if (panel) {
  const [open, setOpen] = signal(false);

  enhance(panel, () => {
    const toggle = panel.querySelector("#toggle"); // <button id="toggle">

    if (!toggle) {
      throw new Error("[data-panel] needs #toggle inside it.");
    }

    on(toggle, "click", () => setOpen((value) => !value));

    when(
      panel, // parent the region is written into
      open, // condition (signal)
      () => {
        const body = document.createElement("div");
        text(body, "Now open"); // a value, not a node
        return body;
      },
      () => document.createTextNode("Collapsed"),
    );
  });
}
```

The branch re-renders only when the boolean actually flips, so unrelated signal
changes leave the open panel — and any state inside it — untouched.

If a branch throws during a later flip, structural reconciliation stops and the
region must be disposed and recreated. See
[Region failures](./dom.md#region-failures) for the shared `when()` / `each()`
failure rule, which covers a throwing condition and cleanup as well.

## Render a keyed list with `each()`

`each()` renders one owner scope per item and reconciles by `key`. Persistent
keys keep their DOM (moved when needed), new keys mount in list order, and
removed keys dispose. Keys must be unique; a duplicate throws before
reconciliation changes the committed DOM. On an update that error also stops the
list for good — later writes are ignored — so de-duplicate before you set (see
[Region failures](./dom.md#region-failures)).

```html
<ul data-todos></ul>
```

```js verify
import { signal } from "domjuggler/core";
import { each, enhance, on, text } from "domjuggler/dom";

const list = document.querySelector("[data-todos]"); // the <ul> you pass in
const [todos, setTodos] = signal([{ id: 1, label: "First" }]);
let nextId = 2;

if (list) {
  enhance(list, () => {
    each(
      list, // parent the rows are written into
      todos, // the list (signal)
      (todo) => todo.id, // key
      (todo) => {
        const li = document.createElement("li"); // row node returned to each()
        const label = document.createElement("span");
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "Remove";
        text(label, () => todo().label); // live same-key item
        li.append(label, remove);
        on(remove, "click", () =>
          setTodos((items) => items.filter((item) => item.id !== todo().id)),
        );
        return li;
      },
    );
  });
}

function addTodo(label) {
  setTodos((items) => [...items, { id: nextId++, label }]);
}
```

Because rows are keyed, render runs once per `id`. Its item and index arguments
are accessors: a fresh object with the same key updates `todo()`, and reordering
updates the index accessor while moving existing DOM instead of rebuilding it.

The `<ul>` starts empty on purpose: `each()` does not discover or hydrate rows
already in it, so server-rendered rows would stay alongside the ones it renders
— see [Server-rendered lists](./dom.md#server-rendered-lists).

Use `options.before` on either operator to insert the region before an existing
child of the parent instead of appending it.

## Build Nested DOM And Keep References

Client-owned DOM needs two things at once: the structure, and a handle on every
node you are going to bind. A three-line helper in your own project keeps both
readable. Here it is called `h(tag, props, ...children)`: it creates the
element, copies `props` onto it, and appends the children. `props` are set as
properties, so `type`, `textContent`, `className`, `value`, and ARIA properties
like `ariaLabel` all work.

Declare the leaves, compose the tree, then bind — each step stays at one indent
level.

```js verify
import { signal } from "domjuggler/core";
import { classList, on, text } from "domjuggler/dom";

// Your own helper, not a domjuggler export: creates the element, copies props
// onto it, and appends the children.
function h(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function createTodoRow(todo, onRemove) {
  const [done, setDone] = signal(false);

  const checkbox = h("input", { type: "checkbox" });
  const label = h("span");
  const remove = h("button", {
    type: "button",
    ariaLabel: "Remove",
    textContent: "×",
  });

  const field = h("label", null, checkbox, label);
  const row = h("li", null, field, remove);

  text(label, () => todo().label);
  classList(row, () => ({ done: done() }));
  on(checkbox, "change", () => setDone(checkbox.checked));
  on(remove, "click", () => onRemove(todo().id));

  return row;
}
```

Return `row` from an `each()` render callback, append it inside `mount()`, or
use it anywhere a `Node` is accepted.

Two caveats. `Object.assign` sets properties, not attributes: reflected
properties like `ariaLabel` cover most cases, but use `setAttribute` for
anything non-reflected and `node.dataset` for `data-*`. And elements built in
JavaScript carry no whitespace between them, so space inline children with CSS
(`display: flex; gap: 0.5ch`) instead of inserting `" "` text nodes.

This helper stays in your project. domjuggler ships no element builder on
purpose: `when()` and `each()` accept any `Node`, `DocumentFragment`, or array
of nodes, so your own factory, a third-party builder, or a cloned `<template>`
(the next recipe) all compose the same way.

## Clone A `<template>` For Keyed Rows

Write the row's HTML once, inside a `<template>`, and give every item a copy of
it. This is the alternative to building rows in JavaScript (the previous recipe)
when a row has a lot of markup: the HTML stays readable, and JavaScript only
binds it. No HTML string is involved, so it also works under a strict CSP.

```html
<ul data-todos></ul>

<template data-todo-row>
  <li>
    <span data-label></span>
    <button type="button" aria-label="Remove">×</button>
  </li>
</template>
```

Mark the parts JavaScript needs with `data-*` attributes, not `id`s: every row
is a copy of the template, so an `id` would repeat on the page.

```js verify
import { signal } from "domjuggler/core";
import { classList, each, on, text } from "domjuggler/dom";

const list = document.querySelector("[data-todos]"); // the <ul> you pass in
const template = document.querySelector("[data-todo-row]");
const [todos, setTodos] = signal([{ id: 1, label: "First" }]);

if (list && template instanceof HTMLTemplateElement) {
  // The master copy every row clones from — never mutate it, only clone it.
  const rowTemplate = template.content;

  each(
    list,
    todos,
    (todo) => todo.id, // key
    (todo, index) => {
      // Read every reference out of the clone *before* returning it: a
      // fragment empties as soon as each() inserts it.
      const clone = document.importNode(rowTemplate, true);
      const row = clone.querySelector("li");
      const label = clone.querySelector("[data-label]");
      const remove = clone.querySelector("button");

      if (!row || !label || !remove) {
        throw new Error(
          "[data-todo-row] needs an <li> with [data-label] and a <button>.",
        );
      }

      text(label, () => todo().label); // live item accessor
      classList(row, () => ({ first: index() === 0 })); // live index accessor
      on(remove, "click", () =>
        setTodos((items) => items.filter((item) => item.id !== todo().id)),
      );

      return row;
    },
  );
}
```

`document.importNode(content, true)` and `content.cloneNode(true)` do the same
work here; `importNode` is the better default in TypeScript because it preserves
the `DocumentFragment` type, while `cloneNode` widens to `Node` and loses
`querySelector`.

Returning the row element is the common case. Returning the whole clone works
too: `when()` and `each()` capture a fragment's children up front and track
those, so a template with several top-level nodes stays a single keyed row. The
one place a fragment is rejected is as a region's *parent* — see
[Region parents](./dom.md#region-parents) — because inserting it would move the
anchors out and leave the region pointing at an empty container.

## Cancellable Async Work

domjuggler deliberately ships no resource abstraction and never cancels async
work for you. This pattern is the canonical substitute: the synchronous setup
owns an `AbortController`, registers the abort with `onCleanup()` before any
request exists, and every continuation guards against stale results.

```html
<section data-profile>
  <button type="button">Load profile</button>
  <p role="status" aria-live="polite"></p>
</section>
```

```js verify
import { onCleanup, signal } from "domjuggler/core";
import { enhance, on, text } from "domjuggler/dom";

const section = document.querySelector("[data-profile]");

if (section) {
  enhance(section, () => {
    const button = section.querySelector("button");
    const status = section.querySelector("[role='status']");

    if (!button || !status) {
      throw new Error(
        "[data-profile] needs a <button> and a [role='status'] inside it.",
      );
    }

    const [message, setMessage] = signal("Not loaded.");
    let controller = null;

    // Registered synchronously, so disposing the scope aborts whatever
    // request is in flight at that moment.
    onCleanup(() => controller?.abort());

    text(status, message);

    on(button, "click", async () => {
      // One request at a time: starting a new one cancels the previous.
      controller?.abort();
      controller = new AbortController();
      const { signal: abortSignal } = controller;

      setMessage("Loading…");

      try {
        const response = await fetch("/api/profile", { signal: abortSignal });

        // fetch() only rejects on network failure, so an HTTP error still
        // arrives here as a resolved response — usually with a JSON error
        // body that would parse cleanly and read as success.
        if (!response.ok) {
          throw new Error(`Request failed with ${response.status}`);
        }

        const data = await response.json();

        // Stale-result guard: if a newer click or scope disposal aborted
        // this request while it was awaiting, its result must not win.
        if (abortSignal.aborted) {
          return;
        }

        setMessage(typeof data?.name === "string" ? data.name : "No name.");
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return; // expected: superseded by a newer request or disposed
        }

        if (!abortSignal.aborted) {
          setMessage("Request failed.");
        }
      }
    });
  });
}
```

Four parts make it safe:

- **`AbortController` ownership** — the controller lives in the synchronous
  setup closure, so the scope can reach and abort it at disposal time.
- **Synchronous `onCleanup()`** — registered before any request exists; a
  cleanup registered after an `await` would be silently dropped.
- **Stale-result guards** — every continuation checks `aborted` before
  writing, and expected `AbortError` rejections are swallowed.
- **An explicit `response.ok` check** — `fetch()` rejects only on network
  failure, so without it a 500 carrying a JSON error body parses as a
  successful payload and renders as missing data rather than an error.

The same shape scales to route views — see the
[hybrid-navigation example](../examples/hybrid-navigation/README.md) — and to
any listener-driven request.
