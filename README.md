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

ESM-only. The split entries are readable for bundler use; the self-contained
standalone entry is minified for direct browser loading. Source maps are not
published. Use it with a bundler, straight from a CDN, or by copying that single
file into a static site — see
[Browser without a bundler](https://github.com/domjuggler/domjuggler/blob/main/docs/browser-without-bundler.md).

```html
<!-- No install, no bundler — load it from a CDN (after publish): -->
<script type="module">
  import { signal, enhance, on, text } from "https://esm.sh/domjuggler@0.1.0";
</script>
```

## Quick start

The server-rendered HTML stays in place; the script binds reactivity to it.

```html
<main>
  <p>Count: <span id="count">0</span></p>
  <button id="inc">+1</button>
</main>
<script type="module" src="/app.js"></script>
```

```js verify
// app.js
import { signal } from "domjuggler/core";
import { enhance, on, text } from "domjuggler/dom";

const main = document.querySelector("main");

if (!main) {
  throw new Error("Expected the counter root.");
}

const [count, setCount] = signal(0);

enhance(main, (root) => {
  const label = root.querySelector("#count");
  const button = root.querySelector("#inc");

  if (!label || !button) {
    return;
  }

  text(label, count);
  on(button, "click", () => setCount((n) => n + 1));
});
```

`signal()` holds reactive state, `enhance()` attaches behavior to existing DOM
inside a disposable scope, and `text()`/`on()` bind to it. The
[Getting started](https://github.com/domjuggler/domjuggler/blob/main/docs/getting-started.md) guide covers the `mount`, islands,
conditional/list, and shared-state patterns.

## What you get

- fine-grained reactivity: `signal`, `memo`, `effect`, `batch`, `root`, `onCleanup`, `untrack`
- DOM bindings that update in place: `text`, `attr`, `prop`, `classList`, `style`, `on`
- `enhance()` for existing HTML and `mount()` for client-owned containers
- anchored `when()` conditionals and keyed `each()` lists — they update a slice of the DOM, never re-rendering the parent
- a small islands runtime with `load`, `idle`, `visible`, and `media`
  strategies plus idle-timeout and visibility-margin options
- automatic cleanup through an owner tree: disposing a scope tears down its effects, listeners, and owner-managed region DOM

## Public entry points

- `domjuggler` (re-exports the public API)
- `domjuggler/core`
- `domjuggler/dom`
- `domjuggler/islands`
- `domjuggler/standalone` (the same public surface as `domjuggler`, built as a
  single self-contained file for no-bundler use)

Loading without a bundler? The browser cannot resolve the bare `"domjuggler"`
specifier on its own. Use a CDN (`https://esm.sh/domjuggler@0.1.0`), copy the
single-file build (`dist/standalone/domjuggler.js`) into your site, or set up an
import map — all three are covered in
[Browser without a bundler](https://github.com/domjuggler/domjuggler/blob/main/docs/browser-without-bundler.md).

## Docs

- [Docs home](https://github.com/domjuggler/domjuggler/blob/main/docs/README.md)
- [Changelog](https://github.com/domjuggler/domjuggler/blob/main/CHANGELOG.md)
- [Getting started](https://github.com/domjuggler/domjuggler/blob/main/docs/getting-started.md)
- [Browser without a bundler](https://github.com/domjuggler/domjuggler/blob/main/docs/browser-without-bundler.md)
- [DOM guide](https://github.com/domjuggler/domjuggler/blob/main/docs/dom.md)
- [Core reactivity](https://github.com/domjuggler/domjuggler/blob/main/docs/core.md)
- [Recipes](https://github.com/domjuggler/domjuggler/blob/main/docs/recipes.md)
- [TypeScript](https://github.com/domjuggler/domjuggler/blob/main/docs/typescript.md)
- [API reference](https://github.com/domjuggler/domjuggler/blob/main/docs/api.md)
- [Architecture](https://github.com/domjuggler/domjuggler/blob/main/docs/architecture.md)
- [Lifecycle and cleanup](https://github.com/domjuggler/domjuggler/blob/main/docs/lifecycle-and-cleanup.md)
- [Islands](https://github.com/domjuggler/domjuggler/blob/main/docs/islands.md)
- [Technical reading path](https://github.com/domjuggler/domjuggler/blob/main/docs/technical-tutorial.md)
- [Technical deep dive](https://github.com/domjuggler/domjuggler/blob/main/docs/technical-deep-dive.md)
- [Code tour](https://github.com/domjuggler/domjuggler/blob/main/docs/code-tour.md) — a hands-on, foundation-first curriculum for reading the source

## Running the examples

```bash
npm install            # once

npm run examples:dev   # the 8 main examples (Vite, live reload — open the printed URL)
```

The two no-bundler demos load the real built file, so build and copy it first:

```bash
npm run build
npm run examples:dropin:sync
npm run examples:static   # open http://localhost:5050/
```

`static-dropin` works immediately; `cdn-esm-sh` only works once the package is
published (it loads from a CDN). Serve over HTTP as shown — `file://` cannot load
ES modules.

## Development

domjuggler builds with `tsdown`, lints and formats with `biome`, type-checks with
strict `typescript`, and tests with `vitest` (unit) plus Vitest Browser Mode
on Playwright-provided Chromium, Firefox, and WebKit engine builds. `publint`
and `attw` validate the published package. See [CONTRIBUTING.md](https://github.com/domjuggler/domjuggler/blob/main/CONTRIBUTING.md) for setup,
[AGENTS.md](https://github.com/domjuggler/domjuggler/blob/main/AGENTS.md) for contributor conventions and package boundaries,
and [SECURITY.md](https://github.com/domjuggler/domjuggler/blob/main/SECURITY.md) for the security policy.

Development requires Node `>=24.11`. First-time setup installs the Playwright
browsers once (no `sudo`):

```bash
npm install
npm run test:browser:install
```

Common commands:

```bash
npm run build         # build dist/
npm test              # unit + browser on Playwright Chromium, Firefox, and WebKit engines
npm run test:unit     # unit tests only (Node)
npm run test:browser  # browser tests on Chromium only
npm run test:coverage # whole-src coverage report: unit + browser on Chromium (never gates)
npm run test:coverage:unit  # fast Node-only coverage — core graph only; DOM/islands read low by design (never gates)
npm run precommit     # typecheck (lib + examples + scripts) + unit + Chromium browser tests
npm run check         # full gate: builds + example smoke + lint + types + full browser matrix + package checks
npm run check:examples # Chromium-smoke prepared examples under Trusted Types CSP
npm run check:sinks   # ban HTML-string sinks (innerHTML & co) from source and teaching material (gates in check)
npm run check:size    # gzipped size budgets per entry (gates in check)
npm run check:links   # validate local and same-repo GitHub Markdown links/anchors (gates in check)
npm run check:inline  # type-check the no-bundler examples' inline scripts (gates in check)
npm run check:snippets # type-check docs snippets opted in with ```ts/js verify (gates in check)
npm run examples:dev  # run the Vite examples/ apps with live reload
npm run examples:dropin:sync  # copy the standalone build into the no-bundler demo
npm run examples:static       # serve the no-bundler demos over HTTP (file:// won't work)
npm run size          # report gzipped size per entry (report only; budgets gate via check:size)
npm run bench         # benchmark harness (never gates)
```

`npm run check` is the full gate: it builds the package and all Vite examples,
syncs and browser-smokes the standalone demo (including a path-prefix
deployment pass), enforces the size budgets, lints, runs the HTML-sink source
guard, validates Markdown links and verified snippets, type-checks the
no-bundler inline scripts, typechecks, runs the full cross-browser matrix, and
validates the package — so it needs all three Playwright browsers installed
(`npm run test:browser:install`). On some Linux
systems the browsers also need shared system libraries — if one fails to launch,
run `sudo npx playwright install-deps` once (the only step that needs `sudo`).

A Husky pre-commit hook (installed automatically on `npm install` via the
`prepare` script) runs Biome on staged files plus `npm run precommit` — the
whole-project typechecks, unit tests, and browser tests on Chromium. The full
Chromium, Firefox, and WebKit matrix remains part of `npm run check` and CI.
Bypass the hook when genuinely needed with `git commit --no-verify`.

Publishing runs `prepublishOnly` (`npm run check`), so every publish builds fresh
and tests on all three browser engines — install them first with
`npm run test:browser:install`.

## Notes

- The browser baseline is modern evergreen browsers with native ESM and ES2022
  built-ins. No polyfills are bundled; island cleanup uses `WeakRef`.

- The package is ESM-only by design. Split entries are readable but do not ship
  source maps; the self-contained standalone file is minified. Consumers use it
  with a bundler, from a CDN, or by copying that standalone file — see
  [Browser without a bundler](https://github.com/domjuggler/domjuggler/blob/main/docs/browser-without-bundler.md).
- Generator-specific and framework-specific helpers are intentionally out of
  scope; the runtime stays host-agnostic.

## License

[MIT](./LICENSE) © Julian Ćwirko
