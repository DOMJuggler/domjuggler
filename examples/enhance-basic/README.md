# enhance-basic

This example shows the `enhance()` pattern: HTML already exists, and
`domjuggler` attaches behavior without clearing or rebuilding it.

## Run it

From the repository root:

```bash
npm run examples:dev
```

Then open the printed URL and go to `/enhance-basic/`. The live files are
[`index.html`](./index.html) and [`counter.ts`](./counter.ts).

## HTML

```html
<section data-counter>
  <p>Count: <span data-count>0</span></p>
  <button type="button" data-increment>+1</button>
</section>

<script type="module" src="/assets/counter.js"></script>
```

## Client Module

```js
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

## Why `enhance()`

- existing HTML stays visible
- bindings and listeners are owned by the enhancement scope
- cleanup stops future reactive work and event handlers

Read more in [DOM Guide](../../docs/dom.md).
