# islands-basic

This example shows the generic islands runtime: static HTML marks interactive
regions, and each island module activates only when its strategy fires.

## HTML

```html
<article>
  <h1>Static article</h1>

  <div data-island="counter" data-props='{"start":3}'></div>
  <div data-island="counter" data-client="visible" data-props='{"start":10}'></div>
</article>

<script type="module" src="/assets/islands.js"></script>
```

## Runtime Bootstrap

```js
import { createIslandRuntime } from "domjuggler/islands";

const runtime = createIslandRuntime({
  resolve: (name) => import(`/assets/islands/${name}.js`),
});

const cleanup = runtime.start(document);

// Later, before page teardown:
// cleanup();
// or runtime.destroy();
```

## Island Module

```js
import { signal } from "domjuggler/core";
import { mount, on, text } from "domjuggler/dom";

export function init(element, props) {
  const [count, setCount] = signal(props.start ?? 0);

  return mount(element, (root) => {
    root.innerHTML = `<button type="button">Count: <span></span></button>`;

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

Read more in [Islands](../../docs/islands.md).
