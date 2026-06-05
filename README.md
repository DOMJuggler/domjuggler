# domjuggler

Tiny browser-first reactivity runtime: enhance HTML, hydrate islands, or build an SPA.

domjuggler adds fine-grained reactivity to the DOM with no virtual DOM, no
compiler, and no build step. It is built for server-rendered content first —
pages and apps from any static site generator or backend — where you `enhance()`
existing HTML or hydrate interactive **islands** on demand. You can also build a
JavaScript-owned single-page app with `mount()` plus `when()`/`each()`, though
that is a secondary path: domjuggler is a rendering and reactivity runtime, not a
full framework, and ships no router (bring the history API or a small routing
library).

It feels closer to Solid's reactive model than to a VDOM framework, but stays
smaller and more HTML-first.

## Install

```bash
npm install domjuggler
```

ESM-only, ships minified, and needs no bundler — modern browsers can load it
directly.

## Quick start

The server-rendered HTML stays in place; the script binds reactivity to it.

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

`signal()` holds reactive state, `enhance()` attaches behavior to existing DOM
inside a disposable scope, and `text()`/`on()` bind to it. The
[Getting started](./docs/getting-started.md) guide covers the `mount`, islands,
conditional/list, and shared-state patterns.

## What you get

- fine-grained reactivity: `signal`, `memo`, `effect`, `batch`, `root`, `onCleanup`, `untrack`
- DOM bindings that update in place: `text`, `attr`, `prop`, `classList`, `style`, `on`
- `enhance()` for existing HTML and `mount()` for client-owned containers
- anchored `when()` conditionals and keyed `each()` lists — they update a slice of the DOM, never re-rendering the parent
- a small islands runtime with `load`, `idle`, `visible`, and `media` activation strategies
- automatic cleanup through an owner tree: disposing a scope tears down its effects, listeners, and DOM

## Public entry points

- `domjuggler` (re-exports the public API)
- `domjuggler/core`
- `domjuggler/dom`
- `domjuggler/islands`

For browser modules loaded without a bundler, import by built path or use an
import map — the browser cannot resolve the bare `"domjuggler"` specifier on its
own.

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

## Development

domjuggler builds with `tsdown`, lints and formats with `biome`, type-checks with
strict `typescript`, and tests with `vitest` (unit) plus Vitest Browser Mode on
Playwright (Chromium, Firefox, WebKit). `publint` and `attw` validate the
published package. See [AGENTS.md](./AGENTS.md) for contributor conventions and
package boundaries.

Development requires Node `>=24`. First-time setup installs the Playwright
browsers once (no `sudo`):

```bash
npm install
npm run test:browser:install
```

Common commands:

```bash
npm run build         # build dist/
npm test              # unit + browser on Chromium, Firefox, and WebKit
npm run test:unit     # unit tests only (Node)
npm run test:browser  # browser tests on Chromium only
npm run precommit     # typecheck (lib + examples + scripts) + unit + full Chromium+Firefox+WebKit tests
npm run check         # gate: lint, types, unit + Chromium tests, package checks (assumes a prior build)
npm run check:ci      # build first, then check
npm run check:release # like check, but runs the full Chromium+Firefox+WebKit matrix
npm run examples:dev  # run the examples/ apps with live reload
npm run size          # report gzipped size per entry (never gates)
npm run bench         # benchmark harness (never gates)
```

`npm run check` is the gate and stays on Chromium, so it runs without all three
browsers installed; `npm test` runs the full cross-browser matrix. On some Linux
systems the browsers also need shared system libraries — if one fails to launch,
run `sudo npx playwright install-deps` once (the only step that needs `sudo`).

A Husky pre-commit hook (installed automatically on `npm install` via the
`prepare` script) runs Biome on staged files plus `npm run precommit` — the
whole-project typecheck, the unit tests, and the full browser matrix on all
three engines (Chromium, Firefox, WebKit). It is a strict gate by design, so it
needs all three Playwright browsers installed (`npm run test:browser:install`).
Bypass it when needed with `git commit --no-verify`.

Publishing runs `prepublishOnly` (`npm run build && npm run check:release`), so
every publish builds fresh and tests on all three browser engines — install them
first with `npm run test:browser:install`.

## Notes

- The package is ESM-only by design and ships minified; consumers load it
  directly, no bundler required.
- Generator-specific and framework-specific helpers are intentionally out of
  scope; the runtime stays host-agnostic.

## License

[MIT](./LICENSE) © Julian Ćwirko
