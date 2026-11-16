# Security Policy

## Supported Versions

domjuggler is pre-1.0. Only the latest `0.x` release receives security fixes.

## Reporting a Vulnerability

Please report vulnerabilities privately — do not open a public issue:

- email [julian.cwirko@gmail.com](mailto:julian.cwirko@gmail.com), or
- open a private security advisory on the canonical GitHub repository
  ("Security" → "Report a vulnerability").

Include a minimal reproduction where possible. You should receive a response
within a few days.

## What the Library Guarantees

domjuggler's internals use no HTML sink and no script sink: `text()` writes
`textContent`, the region operators (`when`/`each`) insert real nodes between
comment anchors, and the islands runtime delegates module loading to the
caller-provided `resolve` function without injecting scripts. There is no
HTML-string assignment, no `eval`, no `new Function`, and no `<script>`
injection anywhere in the library. A repo-wide source guard
(`npm run check:sinks`) enforces this, and the package stays functional under
the Trusted Types CSP (`require-trusted-types-for 'script'`). Details:
[Trusted Types and HTML Sinks](./docs/architecture.md#trusted-types-and-html-sinks).

## What Callers Stay Responsible For

The guarantee covers what the library does on its own, not every value you
pass it.

### `attr()` and `prop()` are generic write bindings

`attr()` calls `setAttribute` and `prop()` performs a raw property assignment,
with no name filtering. Binding **untrusted** values to sink-like names is an
XSS surface that belongs to the caller. Categories to treat as sinks (not an
exhaustive list):

- URL-bearing attributes and properties — `href`, `src`, `action`,
  `formaction`. Validate URLs and reject unexpected schemes such as
  `javascript:`.
- Event-handler attributes — `onclick` and the other `on*` names. Never bind
  these from untrusted input.
- HTML-valued sinks — `innerHTML`, `outerHTML`, `srcdoc`.
- Script-loading and script-text sinks — a `<script>` element's `src` or its
  text.
- Parser and string-to-DOM sinks generally.

Under Trusted Types enforcement, binding a raw string to a TT-covered sink
property throws **from inside domjuggler's binding write**, because the
library is the conduit for the caller's value. That is the policy failing
closed, not a domjuggler bug. Trusted Types does not cover URL attributes, so
URL validation stays necessary either way.

### Island names and props are markup input

`data-island` flows into your `resolve` callback and becomes a dynamic
`import()`. Validate the name, or resolve through an explicit allowlist
whenever you `scan()` HTML you did not author — sanitizers keep `data-*`
attributes, so DOMPurify does not remove an injected `data-island`. Strip
`data-island`/`data-props` from untrusted HTML before calling `scan()` on it.

```js
const islands = {
  counter: () => import("./islands/counter.js"),
  "lazy-panel": () => import("./islands/lazy-panel.js"),
};

const runtime = createIslandRuntime({
  resolve: (name) => {
    const load = islands[name];

    if (!load) {
      throw new Error(`Unknown island: ${name}`);
    }

    return load();
  },
});
```

`data-props` is parsed with `JSON.parse` — it executes nothing, but the parsed
object is still attacker-supplied data; validate it inside `init()`.

Full guidance:
[Treat island names and props as untrusted](./docs/islands.md#treat-island-names-and-props-as-untrusted).
