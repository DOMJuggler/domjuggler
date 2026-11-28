# Browser Without a Bundler

domjuggler is ESM-only and ships ready to run in modern browsers, so you can use
it on a plain static HTML page with **no build step**. There are three ways to
load it; pick by how you want to source the code.

| Path | You write | Best for |
| --- | --- | --- |
| **CDN (esm.sh)** | `import … from "https://esm.sh/domjuggler@0.1.0"` | prototypes, demos, quickest start (after publish) |
| **Self-hosted single file** | `import … from "./vendor/domjuggler.js"` | production static sites; works offline, no third party at runtime |
| **Import map** | `import … from "domjuggler"` + a map | self-hosting while keeping bare `"domjuggler"` specifiers |

All three load the **same public API**. The self-hosted and import-map paths use
one file — `domjuggler.js` — that contains the entire surface
(`signal`, `memo`, `effect`, `batch`, `root`, `onCleanup`, `untrack`, `attr`,
`classList`, `style`, `prop`, `text`, `on`, `enhance`, `mount`, `when`, `each`,
`createIslandRuntime`). It is about 6.5 KB gzipped.

## 1. CDN (esm.sh)

Nothing to install or copy. Import everything you need from a **single** esm.sh
specifier:

```html
<main data-counter>
  <p>Count: <span data-count>0</span></p>
  <button type="button" data-increment>+1</button>
</main>

<script type="module">
  import { signal, enhance, on, text } from "https://esm.sh/domjuggler@0.1.0";

  const counter = document.querySelector("[data-counter]");

  if (counter) {
    enhance(counter, () => {
      const label = counter.querySelector("[data-count]");
      const button = counter.querySelector("[data-increment]");

      if (!label || !button) {
        throw new Error(
          "[data-counter] needs [data-count] and [data-increment] inside it.",
        );
      }

      // Start from the count the server rendered.
      const [count, setCount] = signal(Number(label.textContent));

      text(label, count);
      on(button, "click", () => setCount((n) => n + 1));
    });
  }
</script>
```

Notes:

- **Pin a version** (`domjuggler@0.1.0`). Without a version esm.sh serves the
  latest, which can change under you.
- **Import from one specifier.** Pulling `signal` from `…/domjuggler/core` and
  `text` from `…/domjuggler/dom` only stays reactive if the CDN serves a single
  shared copy of domjuggler's internal reactive graph. Importing everything from
  `…/domjuggler@0.1.0` guarantees one instance; the subpaths (`/core`, `/dom`,
  `/islands`) are there for bundler users. This is one case of the general
  rule — the reactive graph is one-per-page (see
  [One instance per page](./architecture.md#one-instance-per-page)).
- esm.sh re-bundles from npm, so this resolves only **after** the package is
  published, and a network request is required at load time.
- **Only npm-file CDNs allowed?** Some environments, AI-built pages among
  them, load scripts only from CDNs such as jsDelivr or unpkg, which serve npm
  files as published. Import the single-file build from one of them instead,
  `https://cdn.jsdelivr.net/npm/domjuggler@0.1.0/dist/standalone/domjuggler.js`:
  it is the same file the self-hosted path below copies.

## 2. Self-hosted single file (recommended for production)

Copy one file into your site and import it by path. No bundler, no CDN, works
offline.

**Get the file** from a versioned install or a CDN download:

```bash
# From an npm install:
npm install domjuggler
mkdir -p vendor
cp node_modules/domjuggler/dist/standalone/domjuggler.js  vendor/domjuggler.js

# …or download a pinned copy once (no install):
mkdir -p vendor
curl -fsSL -o vendor/domjuggler.js https://unpkg.com/domjuggler@0.1.0/dist/standalone/domjuggler.js
```

**Use it** — the whole API comes from this one file:

```html
<main data-counter>
  <p>Count: <span data-count>0</span></p>
  <button type="button" data-increment>+1</button>
</main>

<script type="module">
  import { signal, enhance, on, text } from "./vendor/domjuggler.js";

  const counter = document.querySelector("[data-counter]");

  if (counter) {
    enhance(counter, () => {
      const label = counter.querySelector("[data-count]");
      const button = counter.querySelector("[data-increment]");

      if (!label || !button) {
        throw new Error(
          "[data-counter] needs [data-count] and [data-increment] inside it.",
        );
      }

      const [count, setCount] = signal(Number(label.textContent));

      text(label, count);
      on(button, "click", () => setCount((n) => n + 1));
    });
  }
</script>
```

Notes:

- `domjuggler.js` has **no internal imports**, so the single file is everything
  you need to copy.
- Commit the vendored file to your project so the version is pinned and the site
  builds reproducibly. Re-copy it when you upgrade domjuggler.

## 3. Import map (keep bare specifiers)

If you prefer to write `import … from "domjuggler"` (for example to share code
with a future bundler setup), self-host the single file and map the specifiers to
it. Because the one file exports the full surface, every subpath maps to the same
file:

```html
<script type="importmap">
  {
    "imports": {
      "domjuggler": "/vendor/domjuggler.js",
      "domjuggler/core": "/vendor/domjuggler.js",
      "domjuggler/dom": "/vendor/domjuggler.js",
      "domjuggler/islands": "/vendor/domjuggler.js"
    }
  }
</script>

<script type="module">
  import { signal } from "domjuggler/core";
  import { enhance, on, text } from "domjuggler/dom";
  // …
</script>
```

The import map must appear before the first module script that uses a mapped
specifier.

## Islands without a bundler

The islands runtime loads island modules through the `resolve` you provide, so on
a static site point it at URLs. Both specifier forms work here — the browser
resolves a relative one against the importing module's URL (for the inline
script below, the page's own URL) with no build step involved. The absolute path
is a deliberate choice, not a requirement: it pins islands to a single
origin-root `/islands/` directory, so every page serves them from the same place
regardless of its own depth. Prefer a relative specifier instead if the site is
deployed under a path prefix, where `/islands/…` would point above the
deployment root. Under a bundler the trade-offs are different — see
[Resolver Specifiers](./islands.md#resolver-specifiers).

```html
<div data-island="counter" data-client="visible" data-props='{"start":10}'>
  <p>Loading…</p>
</div>

<script type="module">
  import { createIslandRuntime } from "/vendor/domjuggler.js";

  const runtime = createIslandRuntime({
    resolve: (name) => {
      // data-island is markup input — validate it before it becomes an import.
      if (!/^[a-z0-9-]+$/.test(name)) {
        throw new Error(`Invalid island name: ${name}`);
      }
      return import(`/islands/${name}.js`);
    },
  });

  runtime.scan(document);
</script>
```

Each island module imports domjuggler from the same URL as the page —
`/vendor/domjuggler.js` here — or through the import map. What has to match is
the resolved URL: two different URLs load two copies of the reactive graph (see
[One instance per page](./architecture.md#one-instance-per-page)).

```js
// /islands/counter.js
import { mount, on, signal, text } from "/vendor/domjuggler.js";

function readStart(props) {
  if (!props || typeof props !== "object") return 0;
  const start = props.start;
  return typeof start === "number" && Number.isFinite(start) ? start : 0;
}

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

## ES modules, classic scripts, and globals

The standalone file is a self-contained ES module, not a classic global build.
Importing it does not attach the domjuggler API to `window`. Keep page code in
module files and import the names each file uses:

```html
<button type="button" data-increment>+1</button>

<script type="module">
  import { on } from "./vendor/domjuggler.js";

  const button = document.querySelector("[data-increment]");
  const increment = () => {
    // Update page state.
  };

  if (button) {
    on(button, "click", increment);
  }
</script>
```

Module bindings are lexical. A classic script, or an inline attribute such as
`onclick="increment()"`, cannot see `increment` above. Another module script
also cannot read that local directly: move shared code into a module and import
it where needed. Classic scripts can use dynamic `import()`, but receiving the
module is asynchronous.

The browser fetches and evaluates a module once per resolved URL. Separate
module scripts that import the same store or the same domjuggler file share that
module instance. Different URLs or copied builds can create separate reactive
graphs, so keep to the [one-instance-per-page
rule](./architecture.md#one-instance-per-page). See [Shared State Across Entry
Files Or Islands](./recipes.md#shared-state-across-entry-files-or-islands) for
the shared-module pattern.

Code that expects a global—including a classic-script plugin or an expression
typed into DevTools—cannot discover module imports automatically. When an
integration genuinely needs one, page code can expose a narrow bridge:

```html
<script type="module">
  import { batch, signal } from "./vendor/domjuggler.js";

  window.domjugglerTools = { batch, signal };
</script>
```

That bridge is an application choice, not an additional domjuggler API. Prefer
module imports for ordinary page code, and expose only the names the integration
needs.

## Requirements and caveats

- **Modern browsers only.** The supported matrix is the Playwright-provided
  Chromium, Firefox, and WebKit engine builds exercised by CI. The build targets
  ES2022, ships no polyfills, and does not support legacy engines.
- **ESM only.** Load it from `<script type="module">`. Module scripts are
  deferred by default, so the DOM is parsed before your code runs.
- **Serve over HTTP(S), not `file://`.** ES modules are subject to CORS, so open
  the page through a static server (`npx serve`, `python3 -m http.server`, or any
  host), not by double-clicking the file.
- **Serve JavaScript with a JavaScript MIME type.** Browsers reject module
  scripts served as generic text or binary data. Static hosts and CDNs usually
  configure `.js` correctly, but custom servers must do so explicitly.
- **Bare `"domjuggler"` needs a CDN or an import map.** A copied file is
  referenced by path; the browser cannot resolve the bare specifier on its own.
- **Pin versions on CDNs** so a remote change cannot alter your page.

## See also

- [Getting Started](./getting-started.md)
- [DOM Guide](./dom.md)
- [Islands](./islands.md)
