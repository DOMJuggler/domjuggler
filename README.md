# domjuggler

Tiny browser-first reactivity runtime: enhance HTML, hydrate islands, or build an SPA.

Your server already sent the HTML. domjuggler makes it interactive — fine-grained
reactivity bound directly to the DOM, with no virtual DOM, no compiler, and no
build step required.

One runtime covers three shapes of client-side work:

- **Enhance server-rendered HTML.** `enhance()` binds behavior to markup that is
  already on the page, from any static site generator or backend. Nothing is
  re-rendered, nothing is thrown away, and there is no hydration-mismatch
  failure mode.
- **Hydrate islands.** Ship interactivity only for the parts of a page that need
  it, activated on `load`, `idle`, `visible`, or `media`.
- **Own a container.** `mount()` with `when()` and `each()` runs a
  JavaScript-owned single-page app. This is a rendering and reactivity runtime
  rather than a full framework, so it ships no router — bring the history API or
  a small routing library.

Updates are surgical. A signal change writes to the one text node, attribute, or
list row that depends on it, never to a parent subtree.

## Size

Gzipped and minified, counting each entry's full import closure:

| Import | Gzip |
| --- | --- |
| `domjuggler` — everything | 7.20 KB |
| `domjuggler/core` — reactivity only | 2.50 KB |
| `domjuggler/dom` | 5.08 KB |
| `domjuggler/islands` | 2.51 KB |
| `domjuggler/standalone` — single file, no bundler | 5.84 KB |

Zero runtime dependencies. `npm run size` reproduces this table, and per-entry
budgets gate CI — smallness is a product claim, not an accident.

## Install

```bash
npm install domjuggler
```

ESM-only. Use it with a bundler, straight from a CDN, or by copying one
self-contained file into a static site — see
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
[Getting started](https://github.com/domjuggler/domjuggler/blob/main/docs/getting-started.md)
guide covers the `mount`, islands, conditional/list, and shared-state patterns.

## What you get

- fine-grained reactivity: `signal`, `memo`, `effect`, `batch`, `root`,
  `onCleanup`, `untrack`
- DOM bindings that update in place: `text`, `attr`, `prop`, `classList`,
  `style`, `on`
- `enhance()` for existing HTML and `mount()` for client-owned containers
- anchored `when()` conditionals and keyed `each()` lists — they update a slice
  of the DOM, never re-rendering the parent
- a small islands runtime with `load`, `idle`, `visible`, and `media`
  strategies plus idle-timeout and visibility-margin options
- automatic cleanup through an owner tree: disposing a scope tears down its
  effects, listeners, and owner-managed region DOM
- no HTML-string sinks anywhere in the runtime, so a site can enable the
  Trusted Types CSP and domjuggler keeps working

## Public entry points

- `domjuggler` (re-exports the public API)
- `domjuggler/core`
- `domjuggler/dom`
- `domjuggler/islands`
- `domjuggler/standalone` (the same public surface as `domjuggler`, built as a
  single self-contained file for no-bundler use)

The browser cannot resolve the bare `"domjuggler"` specifier on its own. Without
a bundler, use a CDN, copy `dist/standalone/domjuggler.js` into your site, or set
up an import map — all three are covered in
[Browser without a bundler](https://github.com/domjuggler/domjuggler/blob/main/docs/browser-without-bundler.md).

## Docs

- [Docs home](https://github.com/domjuggler/domjuggler/blob/main/docs/README.md) — the full guide index
- [Getting started](https://github.com/domjuggler/domjuggler/blob/main/docs/getting-started.md)
- [Browser without a bundler](https://github.com/domjuggler/domjuggler/blob/main/docs/browser-without-bundler.md)
- [API reference](https://github.com/domjuggler/domjuggler/blob/main/docs/api.md)
- [Architecture](https://github.com/domjuggler/domjuggler/blob/main/docs/architecture.md)
- [Changelog](https://github.com/domjuggler/domjuggler/blob/main/CHANGELOG.md)

## Development

Requires Node `>=24.11`.

```bash
npm install                    # also installs the pre-commit hook
npm run test:browser:install   # fetch the Playwright browsers (once)

npm run build          # build dist/
npm test               # unit + browser on Chromium, Firefox, and WebKit engines
npm run examples:dev   # run the eight examples with live reload
npm run check          # the full gate, same as CI
```

`npm run check` green is the bar for every change. See
[CONTRIBUTING.md](https://github.com/domjuggler/domjuggler/blob/main/CONTRIBUTING.md)
for the full command set and release process,
[AGENTS.md](https://github.com/domjuggler/domjuggler/blob/main/AGENTS.md) for
conventions and package boundaries, and
[SECURITY.md](https://github.com/domjuggler/domjuggler/blob/main/SECURITY.md)
for the security policy.

## Notes

- The browser baseline is modern evergreen browsers with native ESM and ES2022
  built-ins. No polyfills are bundled; island cleanup uses `WeakRef`.
- ESM-only by design. Split entries are readable and ship no source maps; the
  standalone file is minified.
- Generator-specific and framework-specific helpers are intentionally out of
  scope; the runtime stays host-agnostic.

## License

[MIT](./LICENSE) © Julian Ćwirko
