# Security Policy

## Supported Versions

Only the latest `0.x` release gets security fixes.

## Reporting a Vulnerability

Please report vulnerabilities privately by email to
[julian.cwirko@gmail.com](mailto:julian.cwirko@gmail.com), not in a public
issue.

If you can, include a small example that shows the problem. You should get a
reply within a few days.

## What domjuggler Guarantees

domjuggler never writes HTML strings (as `innerHTML` does), never calls `eval`
or `new Function`, and never adds `<script>` tags. Instead:

- `text()` sets `textContent`.
- `when()` and `each()` insert real DOM nodes.
- Islands load modules only through the `resolve` function you pass in.

Because of this, domjuggler keeps working on pages that enforce Trusted Types
(`require-trusted-types-for 'script'`). A check in the repo
(`npm run check:sinks`) keeps it that way. Details:
[Trusted Types and HTML Sinks](./docs/architecture.md#trusted-types-and-html-sinks).

## What You Are Responsible For

The guarantee covers what domjuggler does by itself. It does not cover the
values you pass to it.

### `attr()` and `prop()` write whatever you give them

`attr()` calls `setAttribute`, and `prop()` sets the property directly. Neither
one checks the name. Binding untrusted values, such as user input, to a
dangerous name can lead to XSS.

Treat these names as dangerous (the list is not complete):

- URLs: `href`, `src`, `action`, `formaction`. Check each URL and reject
  schemes such as `javascript:`.
- Event handlers: `onclick` and the other `on*` names. Never bind them to
  untrusted input.
- HTML: `innerHTML`, `outerHTML`, `srcdoc`.
- Scripts: a `<script>` element's `src` or its text, which `text()` writes
  too.
- Anything else that turns a string into DOM.

On a page that enforces Trusted Types, binding a plain string to a protected
property such as `innerHTML` throws an error. The error comes from inside
domjuggler, because domjuggler makes the write for you. That is Trusted Types
blocking your value, not a domjuggler bug.

Trusted Types protects script URLs, such as a `<script>` element's `src`, but
not other URL attributes such as `href`, so you still need to check URLs
yourself.

### Island names and props come from the page

The `data-island` value goes to your `resolve` function, which turns it into a
dynamic `import()`. When you `scan()` HTML you did not write, check the name or
look it up in a fixed list:

```js
const islands = new Map([
  ["counter", () => import("./islands/counter.js")],
  ["lazy-panel", () => import("./islands/lazy-panel.js")],
]);

const runtime = createIslandRuntime({
  resolve: (name) => {
    const load = islands.get(name);

    if (!load) {
      throw new Error(`Unknown island: ${name}`);
    }

    return load();
  },
});
```

Sanitizers keep `data-*` attributes, so DOMPurify does not remove an injected
`data-island`. If the HTML should start no islands, as with user content,
remove `data-island` and `data-props` from it yourself before you `scan()` it.
If it should start some, the list decides which modules load, but whoever can
write into that HTML still chooses the element and the props. So list only
islands that are safe to start there.

`data-props` is read with `JSON.parse`, so it cannot run code. But its values
can still come from an attacker, so check them inside `init()`.

More in
[Treat island names and props as untrusted](./docs/islands.md#treat-island-names-and-props-as-untrusted).
