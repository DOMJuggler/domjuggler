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

## Use With An AI Coding Agent

domjuggler is likely newer than your coding agent's training data, and several
of its names mean something different in Solid, lit, Svelte, or Astro. The
package ships a short guide for agents,
[`skills/domjuggler/SKILL.md`](../skills/domjuggler/SKILL.md), in the
[Agent Skills](https://agentskills.io) format. To make your agent read it
before writing code, add this block to the instructions file it loads —
`AGENTS.md`, or `CLAUDE.md` for Claude Code:

```md
## domjuggler

This project uses domjuggler, which is likely newer than your training data;
names it shares with Solid, lit, Svelte, and Astro have different signatures
here. Before writing code that imports domjuggler, read
node_modules/domjuggler/skills/domjuggler/SKILL.md (without node_modules:
https://unpkg.com/domjuggler@0.1.0/skills/domjuggler/SKILL.md).
```

Tools that collect skills from installed packages, such as `skills-npm`, find
the guide without the block, and `npx skills add domjuggler/domjuggler`
installs it from the repository.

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

// The counter is optional on a page; its parts are not.
if (root) {
  const cleanup = enhance(root, () => {
    const label = root.querySelector("[data-count]");
    const button = root.querySelector("[data-increment]");

    if (!label || !button) {
      throw new Error(
        "[data-counter] needs [data-count] and [data-increment] inside it.",
      );
    }

    const [count, setCount] = signal(Number(label.textContent));

    text(label, count);
    on(button, "click", () => setCount((value) => value + 1));
  });

  // Later, before removing or replacing root:
  // cleanup();
}
```

What happens:

- `signal(Number(label.textContent))` creates reactive state, starting from the
  count the server rendered
- `text(label, count)` keeps the label synced to the signal
- `on(button, "click", handler)` registers an event listener
- `enhance()` owns the binding and listener cleanup
- a counter that is on the page but missing a part throws an error naming it.
  `enhance()` disposes whatever setup had created and rethrows, so the error
  reaches the console instead of leaving a widget that silently does nothing

### Start From The State On The Page

Server-rendered markup and form controls already hold the starting state, so
read it from them instead of repeating it in JavaScript:

- read before you bind: an accessor binding writes its node as soon as it is
  created, so reading `label.textContent` after `text(label, count)` returns
  the signal's value, not the server's
- read live properties (`value`, `checked`, `selectedIndex`), not attributes:
  the user may have typed before the script loaded, and browsers restore form
  state on reload and on back/forward navigation
- parse explicitly — `Number(…)`, a `data-*` attribute, JSON — and decide what
  an unexpected value means

```html
<form data-newsletter>
  <label><input type="checkbox" name="subscribe" checked /> Subscribe</label>
  <p data-summary>You are subscribed.</p>
</form>
```

```js verify
import { signal } from "domjuggler/core";
import { enhance, on, text } from "domjuggler/dom";

const form = document.querySelector("[data-newsletter]");

if (form) {
  enhance(form, () => {
    const checkbox = form.querySelector("input[name='subscribe']");
    const summary = form.querySelector("[data-summary]");

    if (!(checkbox instanceof HTMLInputElement) || !summary) {
      throw new Error(
        "[data-newsletter] needs a subscribe checkbox and [data-summary].",
      );
    }

    // The live property, not the attribute: a restored form can differ from
    // the markup the server sent.
    const [subscribed, setSubscribed] = signal(checkbox.checked);

    text(summary, () =>
      subscribed() ? "You are subscribed." : "You are not subscribed.",
    );
    on(checkbox, "change", () => setSubscribed(checkbox.checked));
  });
}
```

The [reactive-bindings](../examples/reactive-bindings/README.md) example seeds a
text field the same way.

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

  const cleanup = mount(root, () => {
    // mount() owns the container, so build its contents with real nodes.
    const button = document.createElement("button");
    const label = document.createElement("span");

    button.type = "button";
    button.append("Count: ", label);
    root.append(button);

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
// button, label, and panel are elements selected from the container, e.g.
//   const button = root.querySelector("button");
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

Neither discovers or hydrates existing markup. They render what their callbacks
return, and those nodes become region-owned: removed when their branch or row
is disposed. `each()` over a list that already holds server rows therefore adds
its own rows after them. Either enhance server-rendered rows in place, or let
`each()` own a list that arrives empty — see
[Server-rendered lists](./dom.md#server-rendered-lists).

## Use Islands When Activation Should Be Deferred

HTML:

```html
<!-- The placeholder is visible before (and if) JavaScript runs. A `visible`
     island watches this element's own box, so the host must not be
     `display: contents`. -->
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
build find the island sources and emit a chunk for each. Its extension has to
match theirs too: islands written in TypeScript need `` `./islands/${name}.ts` ``,
or the build finds none of them and every import fails at runtime. The same
pattern with an **absolute** `/islands/…` path is the static-host form, where
you serve those files at that URL yourself; using it under Vite is the usual
first-run failure — it warns, emits no island chunk, and the request 404s.

An explicit map avoids the question entirely. It needs no build-tool support for
variable imports, so it is the portable choice — on plain Rollup, the pattern
above requires `@rollup/plugin-dynamic-import-vars` while this does not:

```js
const islands = new Map([
  ["counter", () => import("./islands/counter.js")],
]);

const runtime = createIslandRuntime({
  resolve: (name) => {
    const load = islands.get(name);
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
  return mount(element, () => {
    // mount() has cleared the placeholder.
    const button = document.createElement("button");
    const label = document.createElement("span"); // the count readout

    button.type = "button";
    button.append("Count: ", label);
    element.append(button);

    text(label, count);
    on(button, "click", () => setCount((value) => value + 1));
  });
}
```

In every example above, `count`/`setCount` and `subscribed`/`setSubscribed`
come from `signal()` — they are reactive state, not DOM nodes. The nodes are
`root` / `form` / `element` — the container you pass in, such as the element
matched by `#app` — and whatever you select from it (when enhancing) or
create inside the callback (when mounting).

Read next:

- [DOM Guide](./dom.md)
- [Lifecycle and Cleanup](./lifecycle-and-cleanup.md)
- [Recipes](./recipes.md)
