# domjuggler

Tiny browser-first fine-grained reactivity and islands runtime for static sites.

## Status

This repository is publish-oriented and locally validated, but the runtime is still in its early implementation phase.

The current implementation now includes:

- a real initial reactive core with signal tracking, lazy memos, automatic effects, batching, owner disposal, and `untrack`
- `Biome` for unified code style linting and formatting
- an npm `min-release-age=4` guard in project `.npmrc`
- a curated public surface for the root and islands entry points
- a disposable cleanup scope for `enhance()`
- reactive `text()`, `attr()`, `prop()`, `classList()`, and `style()` bindings for accessor values, with returned cleanup functions for standalone use
- distinct `mount()` owned-root behavior that clears existing children before setup
- anchored `when()` conditional regions and keyed `each()` list regions, each with owner-scoped disposal of removed branches and rows
- islands lifecycle guards for canceling scheduled load hydration, disposing active islands, retrying after failed hydration, and reporting scheduled background failures through `onError`
- islands `load`, `idle`, `visible`, and `media` activation strategies

The runtime is now feature-complete, and seven runnable examples (Milestone 4) live under `examples/` — run them with `npm run examples:dev`. The remaining work is hardening (Milestone 5).

## Docs

- [Docs home](./docs/README.md)
- [Getting started](./docs/getting-started.md)
- [DOM guide](./docs/dom.md)
- [Core reactivity](./docs/core.md)
- [Recipes](./docs/recipes.md)
- [API reference](./docs/api.md)
- [Architecture](./docs/architecture.md)
- [Lifecycle and cleanup](./docs/lifecycle-and-cleanup.md)
- [Islands](./docs/islands.md)
- [Technical reading path](./docs/technical-tutorial.md)
- [Technical deep dive](./docs/technical-deep-dive.md)

## Example: enhance an existing HTML container

The HTML is server-rendered. The script attaches reactive behavior without rebuilding the DOM.

```html
<main>
  <p>Count: <span id="count">0</span></p>
  <button id="inc">+1</button>
</main>
<script type="module" src="/app.js"></script>
```

```js
// app.js
import { signal } from "domjuggler/core";
import { enhance, on, text } from "domjuggler/dom";

const [count, setCount] = signal(0);

enhance(document.querySelector("main"), (root) => {
  text(root.querySelector("#count"), count);
  on(root.querySelector("#inc"), "click", () => setCount((n) => n + 1));
});
```

What each piece does:

- `signal(0)` is the unit of reactive state. Calling `count()` reads the current value and registers a dependency; `setCount(n => n + 1)` updates it and notifies anything that read it.
- `enhance(root, setup)` runs `setup` inside a disposable reactive scope tied to an existing DOM subtree. It never clears or re-renders the subtree — the server-rendered HTML stays intact.
- `text(node, accessor)` keeps the node's text content in sync with the accessor and returns a cleanup. Passing a static value makes it a one-shot write.
- `on(node, type, handler)` attaches an event listener and registers its removal with the surrounding scope, so cleanup happens automatically when the scope disposes.

Other bindings follow the same accessor pattern:

```js
attr(button, "aria-expanded", open);
prop(button, "disabled", saving);
classList(panel, () => ({ "is-open": open() }));
style(panel, () => ({ "--panel-height": `${height()}px` }));
```

Use `enhance` when the container already holds the markup you want — the SSR'd `0` and the `+1` button stay in place, and the script just binds reactivity to them.

## Example: mount into an empty container

The HTML is just a hook. The script owns what goes inside it.

```html
<main id="app"></main>
<script type="module" src="/app.js"></script>
```

```js
// app.js
import { signal } from "domjuggler/core";
import { mount, on, text } from "domjuggler/dom";

const [count, setCount] = signal(0);

mount(document.querySelector("#app"), (root) => {
  // Static markup — safe. Never interpolate untrusted data into innerHTML.
  root.innerHTML = `<p>Count: <span></span></p><button>+1</button>`;

  text(root.querySelector("span"), count);
  on(root.querySelector("button"), "click", () => setCount((n) => n + 1));
});
```

Use `mount` when JS owns the container's contents. `mount()` clears existing children before `setup` runs, making it the owned-root counterpart to `enhance()`.

> Decision rule: use `enhance` when the container's existing HTML is part of what the user should see. Use `mount` when the script renders the container's contents from scratch.

## Conditionals and lists

`when` and `each` are anchored DOM operators: they own a slice of the DOM between
a pair of comment markers and update only that slice as state changes. They do
not re-render their parent.

```js
import { signal } from "domjuggler/core";
import { each, enhance, on, text, when } from "domjuggler/dom";

const [open, setOpen] = signal(false);
const [todos, setTodos] = signal([{ id: 1, label: "Write docs" }]);

enhance(document.querySelector("#app"), (root) => {
  const list = root.querySelector("ul");

  // Conditional region — swaps the branch when `open` flips.
  when(
    root,
    open,
    () => {
      const note = document.createElement("p");
      text(note, "Now open");
      return note;
    },
  );

  // Keyed list region — keyed by id, so rows survive reordering.
  each(
    list,
    todos,
    (todo) => todo.id,
    (todo) => {
      const li = document.createElement("li");
      text(li, todo.label); // rendered once per key
      return li;
    },
  );

  on(root.querySelector("#toggle"), "click", () => setOpen((value) => !value));
});
```

What each piece does:

- `when(parent, condition, render, fallback?)` renders `render` while `condition`
  is truthy and `fallback` while falsy, disposing the outgoing branch's scope
  (its effects, cleanups, and DOM) on each swap. It re-renders only when the
  boolean actually flips.
- `each(parent, list, key, render)` renders one scope per item. Rows whose `key`
  persists keep their DOM (moved when needed), new keys mount, and removed keys
  dispose. Render runs once per key — drive per-item updates with signals.
- Both return a cleanup and tear down automatically when the surrounding
  `enhance`/`mount` scope disposes.

## Islands example

This is the **mount pattern** above, lazy-loaded: the runtime scans for `data-island` markers and only downloads each island module when its activation strategy fires.

```html
<!-- index.html — server-rendered -->
<article>
  <h1>My static page</h1>
  <p>Most of this content is plain HTML.</p>

  <!-- activates on page load (default) -->
  <div data-island="counter" data-props='{"start":3}'></div>

  <!-- activates when scrolled into view; placeholder gives it a real box so
       IntersectionObserver can detect it (an empty zero-height div is unreliable) -->
  <div data-island="counter" data-client="visible" data-props='{"start":10}'>
    <p>Loading…</p>
  </div>
</article>

<script type="module" src="/islands.js"></script>
```

```js
// islands.js — one entry script on every page
import { createIslandRuntime } from "domjuggler/islands";

createIslandRuntime({
  resolve: (name) => import(`/islands/${name}.js`),
}).start();
```

```js
// /islands/counter.js — lazy-loaded only when an island activates
import { signal } from "domjuggler/core";
import { mount, on, text } from "domjuggler/dom";

export function init(el, props) {
  const [count, setCount] = signal(props.start ?? 0);

  return mount(el, (root) => {
    // Static markup — safe. Never interpolate untrusted data into innerHTML.
    root.innerHTML = `<button>Count: <span></span></button>`;

    text(root.querySelector("span"), count);
    on(root.querySelector("button"), "click", () => setCount((n) => n + 1));
  });
}
```

What this shows:

- `data-island="name"` marks an interactive region. The runtime scans for them and lazy-loads the matching module via `resolve(name)`, so unused islands never download.
- `data-client="visible"` opts that island into an activation strategy. The v1 strategies are `load` (default), `idle`, `visible`, and `media`.
- `data-props='{"...":...}'` passes JSON props parsed at activation time.
- Each island module exports `init(el, props)`. Returning a function registers it as the island's cleanup, run on disposal or page navigation.
- Inside an island the full domjuggler API is available — `signal`, `mount`, `text`, `on`, and the rest. Using `mount()` or `enhance()` inside `init()` creates a disposable scope for that island's DOM work.
- An island whose marker already contains server-rendered content can use `enhance(el, setup)` instead of `mount`, following the same decision rule as above.

## Sharing state across islands

Two islands on the same page share state by importing from a common signal module. ESM module identity does the work — there is no separate store API.

```js
// /islands/counter-store.js
import { signal } from "domjuggler/core";

export const [count, setCount] = signal(0);
```

```js
// /islands/counter-button.js — increments
import { mount, on, text } from "domjuggler/dom";
import { count, setCount } from "./counter-store.js";

export function init(el) {
  return mount(el, (root) => {
    // Static markup — safe. Never interpolate untrusted data into innerHTML.
    root.innerHTML = `<button>+1 (<span></span>)</button>`;

    text(root.querySelector("span"), count);
    on(root.querySelector("button"), "click", () => setCount((n) => n + 1));
  });
}
```

```js
// /islands/counter-readout.js — displays only
import { mount, text } from "domjuggler/dom";
import { count } from "./counter-store.js";

export function init(el) {
  return mount(el, (root) => {
    // Static markup — safe. Never interpolate untrusted data into innerHTML.
    root.innerHTML = `Total: <strong></strong>`;

    text(root.querySelector("strong"), count);
  });
}
```

```html
<header>
  <div data-island="counter-readout"></div>
</header>
<main>
  <div data-island="counter-button"></div>
</main>
```

Both islands import `count` from the same module URL, so they read from the same signal closure. Clicking the button updates the readout in the header automatically — even though the islands live in different parts of the page and may activate with different strategies. The same pattern works for non-island enhancement scripts: any module that imports from `counter-store.js` shares its state.

## Public entry points

- `domjuggler`
- `domjuggler/core`
- `domjuggler/dom`
- `domjuggler/islands`

## Tooling

- `biome` for code style linting and formatting
- `tsdown` for library builds
- `typescript` in strict mode
- `vitest` for unit tests
- Vitest Browser Mode with Playwright for browser smoke tests
- `publint` and `attw` for package validation

## Scripts

```bash
npm run build
npm run dev
npm run lint
npm run lint:fix
npm run lint:package
npm run lint:types
npm run typecheck
npm run typecheck:examples
npm run test
npm run test:unit
npm run test:browser
npm run check
npm run check:ci
npm run examples:dev
npm run examples:build
```

The `examples:*` scripts run the example apps under `examples/` with Vite (a
dev-only dependency). `examples:dev` serves them with live reload; the published
package is unaffected.

## Near-term implementation order

1. ~~Add the Milestone 4 examples.~~ Done — seven runnable examples under `examples/`, via `npm run examples:dev`.
2. Harden every lifecycle surface with leak-focused and benchmark coverage (Milestone 5).

The post-Milestone 2 reactive contract review (keep-all verdict) and Milestone 3 (islands runtime, including the `onError` path and `visible`/`media` browser coverage) are complete; see `DOMJUGGLER_PLAN.md`.

## Notes

- The package is ESM-only by design.
- Browser tests require Playwright browser binaries such as `npx playwright install chromium`.
- Harold-specific helpers are intentionally out of scope for this repo.
- The detailed roadmap lives in `DOMJUGGLER_PLAN.md`.
