# multi-entry-shared-state

This example shows how separate entry files or islands can share state through a
normal ESM module. `domjuggler` does not need a separate store API.

## Shared Store

```js
// counter-store.js
import { signal } from "domjuggler/core";

export const [count, setCount] = signal(0);
```

## Increment Island

```js
// counter-button.js
import { mount, on, text } from "domjuggler/dom";
import { count, setCount } from "./counter-store.js";

export function init(element) {
  return mount(element, (root) => {
    root.innerHTML = `<button type="button">+1 (<span></span>)</button>`;

    const button = root.querySelector("button");
    const label = root.querySelector("span");

    if (!button || !label) {
      return;
    }

    text(label, count);
    on(button, "click", () => setCount((value) => value + 1));
  });
}
```

## Readout Island

```js
// counter-readout.js
import { mount, text } from "domjuggler/dom";
import { count } from "./counter-store.js";

export function init(element) {
  return mount(element, (root) => {
    root.innerHTML = `Total: <strong></strong>`;

    const label = root.querySelector("strong");

    if (!label) {
      return;
    }

    text(label, count);
  });
}
```

## HTML

```html
<header>
  <div data-island="counter-readout"></div>
</header>

<main>
  <div data-island="counter-button"></div>
</main>
```

Both modules import `count` from the same module URL, so they share the same
signal closure.

Read more in [Recipes](../../docs/recipes.md).
