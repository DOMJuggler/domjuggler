# Getting Started

`domjuggler` is a small browser-first reactivity runtime. Its main use is
adding reactive behavior to server-rendered HTML and hydrating interactive
islands. Building a JavaScript-owned single-page app is also possible (a
secondary path, not the primary focus), so it is not tied to static sites.

The main decision:

- use `enhance()` when HTML already exists and should stay in place
- use `mount()` when JavaScript owns the container contents (this is the
  building block for SPA-style views, combined with `when()`/`each()`)

## Install And Import

After installation, import from the layer you need:

```js verify
import { signal } from "domjuggler/core";
import { enhance, mount, on, text } from "domjuggler/dom";
import { createIslandRuntime } from "domjuggler/islands";
```

The root entry also re-exports the public API:

```js verify
import { signal, enhance, on, text } from "domjuggler";
```

For browser modules loaded directly without a bundler, the browser cannot
resolve bare specifiers like `"domjuggler"` unless you use an import map or
import built files by path.

## Use Without A Bundler

domjuggler runs on a plain static HTML page with no build step. Load it from a
CDN:

```html
<script type="module">
  import { signal, enhance, on, text } from "https://esm.sh/domjuggler@0.1.0";
</script>
```

…or copy the single-file build (`dist/standalone/domjuggler.js`) into your site
and import everything from it:

```html
<script type="module">
  import { signal, enhance, on, text } from "./vendor/domjuggler.js";
</script>
```

The [Browser without a bundler](./browser-without-bundler.md) guide covers the
CDN, copied-file, and import-map paths in full, plus islands without a bundler.

## Enhance Existing HTML

Use this when the server-rendered HTML is the real UI and JavaScript only adds
behavior.

```html
<main data-counter>
  <p>Count: <span data-count>0</span></p>
  <button type="button" data-increment>+1</button>
</main>
```

```js verify
import { signal } from "domjuggler/core";
import { enhance, on, text } from "domjuggler/dom";

const root = document.querySelector("[data-counter]");

if (root) {
  const [count, setCount] = signal(0);

  const cleanup = enhance(root, (scope) => {
    const label = scope.querySelector("[data-count]");
    const button = scope.querySelector("[data-increment]");

    if (!label || !button) {
      return;
    }

    text(label, count);
    on(button, "click", () => setCount((value) => value + 1));
  });

  // Later, before removing or replacing root:
  // cleanup();
}
```

What happens:

- `signal(0)` creates reactive state
- `text(label, count)` keeps the label synced to the signal
- `on(button, "click", handler)` registers an event listener
- `enhance()` owns the binding and listener cleanup

## Mount Owned DOM

Use this when JavaScript should replace whatever is inside the container.

```html
<main id="app"></main>
```

```js verify
import { signal } from "domjuggler/core";
import { mount, on, text } from "domjuggler/dom";

const root = document.querySelector("#app");

if (root) {
  const [count, setCount] = signal(0);

  const cleanup = mount(root, (scope) => {
    // mount() owns the container, so build its contents with real nodes.
    const button = document.createElement("button");
    const label = document.createElement("span");

    button.type = "button";
    button.append("Count: ", label);
    scope.append(button);

    text(label, count);
    on(button, "click", () => setCount((value) => value + 1));
  });

  // Later, before removing or replacing root:
  // cleanup();
}
```

`mount()` clears existing children before setup. Cleanup stops reactive work and
listeners, but it does not restore the previous DOM.

Build owned DOM with `document.createElement` or by cloning a `<template>` —
domjuggler has no HTML-string rendering path, and keeping markup out of strings
is what lets a page run it under a strict CSP (see
[Trusted Types and HTML Sinks](./architecture.md#trusted-types-and-html-sinks)).
[Clone A Template For Keyed Rows](./recipes.md#clone-a-template-for-keyed-rows)
shows the template path end to end.

## Add Common Bindings

All simple DOM bindings accept either a static value or an accessor.

```js
// button, label, and panel are elements selected inside the scope, e.g.
//   const button = scope.querySelector("button");
// open and saving are signals.

text(label, () => (open() ? "Close" : "Open"));
attr(button, "aria-expanded", () => (open() ? "true" : "false"));
prop(button, "disabled", saving);
classList(panel, () => ({ "is-open": open() }));
style(panel, () => ({ "--panel-opacity": open() ? 1 : 0 }));
```

Inside `enhance()` or `mount()`, these are cleaned up automatically. Outside a
scope, keep the returned cleanup.

## Render Conditionals and Lists

For DOM that appears, disappears, or repeats, use the anchored region operators
`when(parent, condition, render, fallback?)` and
`each(parent, list, key, render)`. They own a slice of the DOM between comment
anchors and update only that slice — `when()` swaps branches when the condition
flips, and `each()` reconciles a keyed list. See the
[DOM Guide](./dom.md) and [Recipes](./recipes.md) for details.

## Use Islands When Activation Should Be Deferred

HTML:

```html
<!-- The placeholder gives a `visible` island a real box before hydration; an
     empty zero-height element is unreliable with IntersectionObserver. -->
<div data-island="counter" data-client="visible" data-props='{"start":10}'>
  <p>Loading…</p>
</div>
```

Runtime bootstrap:

```js verify
import { createIslandRuntime } from "domjuggler/islands";

const runtime = createIslandRuntime({
  resolve: (name) => {
    // data-island is markup input — validate it before it becomes an import.
    if (!/^[a-z0-9-]+$/.test(name)) {
      throw new Error(`Invalid island name: ${name}`);
    }
    // Relative static part: this is what a bundler can expand into one chunk
    // per island. See Resolver Specifiers below.
    return import(`./islands/${name}.js`);
  },
});

const cleanup = runtime.scan(document);
```

The name check matters because `resolve` turns a DOM attribute into a module
import. For islands inside HTML you did not author, use an allowlist instead —
see
[Treat island names and props as untrusted](./islands.md#treat-island-names-and-props-as-untrusted).

`resolve` is the one part of this that depends on your build. Keep the static
part of the specifier **relative** (`./islands/…`): on Vite that is what lets the
build find the island sources and emit a chunk for each. The same pattern with an
**absolute** `/islands/…` path is the static-host form, where you serve those
files at that URL yourself; using it under Vite is the usual first-run failure —
it warns, emits no island chunk, and the request 404s.

An explicit map avoids the question entirely. It needs no build-tool support for
variable imports, so it is the portable choice — on plain Rollup, the pattern
above requires `@rollup/plugin-dynamic-import-vars` while this does not:

```js
const islands = {
  counter: () => import("./islands/counter.js"),
};

const runtime = createIslandRuntime({
  resolve: (name) => {
    const load = islands[name];
    if (!load) throw new Error(`Unknown island: ${name}`);
    return load();
  },
});
```

See [Resolver Specifiers](./islands.md#resolver-specifiers) for the full rule
and [Browser Without a Bundler](./browser-without-bundler.md) for the no-build
setup.

Island module:

```js verify
import { signal } from "domjuggler/core";
import { mount, on, text } from "domjuggler/dom";

function readStart(props) {
  if (!props || typeof props !== "object") return 0;
  const start = props.start;
  return typeof start === "number" && Number.isFinite(start) ? start : 0;
}

export function init(element, props) {
  const [count, setCount] = signal(readStart(props));

  // element is the island's own element, handed to init() by the runtime.
  return mount(element, (scope) => {
    // scope is that same element; mount() has cleared the placeholder.
    const button = document.createElement("button");
    const label = document.createElement("span"); // the count readout

    button.type = "button";
    button.append("Count: ", label);
    scope.append(button);

    text(label, count);
    on(button, "click", () => setCount((value) => value + 1));
  });
}
```

In every example above, `count`/`setCount` come from `signal()` — they are
reactive state, not DOM nodes. The nodes are `root` / `element` — the container
you pass in, such as the element matched by `#app` — and whatever you select
from `scope` (when enhancing) or create inside the callback (when mounting).

Read next:

- [DOM Guide](./dom.md)
- [Lifecycle and Cleanup](./lifecycle-and-cleanup.md)
- [Recipes](./recipes.md)
