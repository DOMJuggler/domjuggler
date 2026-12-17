# domjuggler

Tiny browser-first reactivity runtime: enhance HTML, hydrate islands, or build an SPA.

**Website:** [www.domjuggler.com](https://www.domjuggler.com) — searchable docs and
live examples.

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

**Using an AI coding agent?** The package ships a guide for agents,
[`skills/domjuggler/SKILL.md`](https://github.com/domjuggler/domjuggler/blob/main/skills/domjuggler/SKILL.md),
and
[Getting started](https://github.com/domjuggler/domjuggler/blob/main/docs/getting-started.md#use-with-an-ai-coding-agent)
shows how to point your agent at it.

## Install

```bash
npm install domjuggler
```

ESM-only. Use it with a bundler, straight from a CDN, or by copying one
self-contained file into a static site — see
[Browser without a bundler](https://github.com/domjuggler/domjuggler/blob/main/docs/browser-without-bundler.md).

```html
<!-- No install, no bundler — load it from a CDN: -->
<script type="module">
  import { signal, enhance, on, text } from "https://esm.sh/domjuggler@0.1.0";
</script>
```

## Quick start

Two files, no build step. The server renders the counter, current value
included, and a module script binds behavior to that markup in place. Serve the
folder with any static server (`npx serve`, `python3 -m http.server`) — module
scripts do not run from `file://`.

```html
<!-- index.html -->
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Counter</title>
    <!-- Resolves the bare "domjuggler" import to one pinned copy. -->
    <script type="importmap">
      { "imports": { "domjuggler": "https://esm.sh/domjuggler@0.1.0" } }
    </script>
    <script type="module" src="./app.js"></script>
  </head>
  <body>
    <main data-counter>
      <p>Count: <span data-count>3</span></p>
      <button type="button" data-increment>+1</button>
    </main>
  </body>
</html>
```

```js verify
// app.js
import { enhance, on, signal, text } from "domjuggler";

const counter = document.querySelector("[data-counter]");

// A page without a counter has nothing to enhance.
if (counter) {
  enhance(counter, () => {
    const label = counter.querySelector("[data-count]");
    const button = counter.querySelector("[data-increment]");

    // A counter missing part of its markup is a bug: name the missing part.
    if (!label || !button) {
      throw new Error(
        "[data-counter] needs [data-count] and [data-increment] inside it.",
      );
    }

    // Start from the count the server rendered. Read it before binding:
    // text() writes as soon as it is created.
    const [count, setCount] = signal(Number(label.textContent));

    text(label, count);
    on(button, "click", () => setCount((n) => n + 1));
  });
}
```

`signal()` holds reactive state — seeded from the markup, so the HTML stays the
source of truth — `enhance()` attaches behavior to existing DOM inside a
disposable scope, and `text()`/`on()` bind to it.

With a bundler, drop the import map: after `npm install domjuggler` the same
`app.js` works unchanged. To self-host instead of using a CDN, point the map at
a copy of `dist/standalone/domjuggler.js` — see
[Browser without a bundler](https://github.com/domjuggler/domjuggler/blob/main/docs/browser-without-bundler.md).
The
[Getting started](https://github.com/domjuggler/domjuggler/blob/main/docs/getting-started.md)
guide covers `mount()`, islands, conditional and list regions, and shared state.

## Why domjuggler?

It is built for pages where the server renders the HTML and JavaScript adds
behavior to it without taking it over.

- **Behavior lives in JavaScript modules, not in markup.** Scripts select
  elements and bind to them, so you import, type-check, and test them like any
  other code. No expressions are evaluated from attributes — the runtime has no
  `eval`, no `new Function`, and no HTML strings — so it keeps working under a
  strict CSP with Trusted Types enforced.
- **One call cleans up.** `enhance()`, `mount()`, and `root()` own every
  binding, listener, effect, and region created inside them. Call their cleanup
  before you replace a fragment or swap a route, and nothing keeps running
  behind the removed DOM.
- **Lists keep their state.** `each()` moves only the rows whose order changed.
  Untouched rows keep focus, media, and iframe state on every engine, and moved
  rows keep it too where the browser has native `moveBefore()`.
- **Types do real work.** `on()` infers each event's type from the element and
  event name, `prop()` checks property names and value types, and island props
  stay `unknown` until you validate them.
- **No toolchain required.** One self-contained file of about 6.7 KB gzipped runs
  from a CDN or your own server; with a bundler, import only the layer you need.

It is not the right tool when:

- **you want components or templates** — there is no component model, template
  syntax, or JSX; you bind DOM that already exists or that you create
- **you need domjuggler itself to render HTML on the server**, or to hydrate
  that HTML automatically from client render code — your host renders it, and
  `when()`/`each()` do not discover or hydrate
  [server-rendered markup](https://github.com/domjuggler/domjuggler/blob/main/docs/dom.md#server-rendered-lists)
- **you want a framework's batteries** — there is no router, store, or async
  resource layer, and reactive callbacks are synchronous: async work belongs in
  event handlers, cancelled through an `AbortController`
- **your app is mostly a large client-side state graph** — the primary focus is
  enhancement and islands, so benchmark large reactive graphs against your own
  workload before choosing it

## Size

Gzipped and minified, counting each entry's full import closure:

| Import | Gzip |
| --- | --- |
| `domjuggler` — everything | 8.19 KB |
| `domjuggler/core` — reactivity only | 3.00 KB |
| `domjuggler/dom` | 6.02 KB |
| `domjuggler/islands` | 2.52 KB |
| `domjuggler/standalone` — single file, no bundler | 6.74 KB |

Each split entry is the sum of its separately gzipped files, while
`domjuggler/standalone` is the same code gzipped as one file — which is why
"everything" measures larger than standalone. The rows overlap
(`domjuggler/dom` already includes core), so do not add them together.

Zero runtime dependencies. `npm run size` reproduces this table, and per-entry
budgets gate CI — smallness is a product claim, not an accident.

## What you get

- fine-grained reactivity: `signal`, `memo`, `effect`, `batch`, `root`,
  `onCleanup`, `untrack`
- DOM bindings that update in place: `text`, `attr`, `prop`, `classList`,
  `style`, `on`
- `enhance()` for existing HTML and `mount()` for client-owned containers
- anchored `when()` conditionals and keyed `each()` lists — they update a slice
  of the DOM, never re-rendering the parent, and a reorder moves only the rows
  whose order changed. They do not automatically discover or hydrate
  [server-rendered markup](https://github.com/domjuggler/domjuggler/blob/main/docs/dom.md#server-rendered-lists)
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
  single self-contained file for no-bundler use). It has its own copy of the
  reactive graph, so never mix it with the other entries on one page: their
  signals and effects would not see each other.

The browser cannot resolve the bare `"domjuggler"` specifier on its own. Without
a bundler, use a CDN, copy `dist/standalone/domjuggler.js` into your site, or set
up an import map — all three are covered in
[Browser without a bundler](https://github.com/domjuggler/domjuggler/blob/main/docs/browser-without-bundler.md).

## Docs

- [Website](https://www.domjuggler.com/docs/overview) — the same docs with search, plus
  [live examples](https://www.domjuggler.com/examples)
- [Docs home](https://github.com/domjuggler/domjuggler/blob/main/docs/README.md) — the full guide index
- [Getting started](https://github.com/domjuggler/domjuggler/blob/main/docs/getting-started.md)
- [Agent guide](https://github.com/domjuggler/domjuggler/blob/main/skills/domjuggler/SKILL.md) — for AI coding agents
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
for setup and commands,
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

[MIT](https://github.com/domjuggler/domjuggler/blob/main/LICENSE) © Julian Ćwirko
