# islands-basic

This example shows the generic islands runtime: static HTML marks interactive
regions, and each island module activates only when its strategy fires.

## Run it

From the repository root:

```bash
npm run examples:dev
```

Then open the printed URL and go to `/islands-basic/`. The first island
(`counter`) activates on `load`. The second (`lazy-panel`) only activates once
scrolled into view (`data-client="visible"`).

To see the lazy load: open the **Network** tab, then scroll down to the second
island. You should see `lazy-panel.ts` requested only at that moment — its
module is not fetched on page load. The two islands use **different** modules on
purpose; if they shared one, the second would hit the ES-module cache and you'd
see no request.

The live files are [`index.html`](./index.html), the runtime bootstrap
[`islands.ts`](./islands.ts), and the island modules
[`islands/counter.ts`](./islands/counter.ts) and
[`islands/lazy-panel.ts`](./islands/lazy-panel.ts).

## HTML

```html
<article>
  <h1>Static article</h1>

  <!-- activates on load -->
  <div data-island="counter" data-props='{"start":3}'></div>

  <!-- separate module, fetched only when scrolled into view; the placeholder
       gives it a real box so IntersectionObserver can detect it -->
  <div data-island="lazy-panel" data-client="visible">
    <p>Placeholder — not hydrated yet.</p>
  </div>
</article>

<script type="module" src="./islands.ts"></script>
```

## Runtime Bootstrap

```js
import { createIslandRuntime } from "domjuggler/islands";

// A static resolver map keeps a bundler's dynamic-import analysis happy and
// mirrors how a real site maps island names to built chunks.
const modules = {
  counter: () => import("./islands/counter.js"),
  "lazy-panel": () => import("./islands/lazy-panel.js"),
};

const runtime = createIslandRuntime({
  resolve: (name) => {
    const load = modules[name];
    if (!load) {
      throw new Error(`Unknown island: ${name}`);
    }
    return load();
  },
  // Scheduled (load/idle/visible/media) background failures are reported here,
  // defaulting to console.error. Direct hydrate() calls reject to their caller
  // instead.
  onError: (error, _element, name) => {
    console.error(`Island "${name}" failed to activate`, error);
  },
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

// data-props accepts any JSON value, so validate before reading fields.
function startCount(props) {
  if (!props || typeof props !== "object") return 0;
  const start = props.start;
  return typeof start === "number" && Number.isFinite(start) ? start : 0;
}

export function init(element, props) {
  const [count, setCount] = signal(startCount(props));

  return mount(element, (root) => {
    const button = document.createElement("button");
    const label = document.createElement("span");

    button.type = "button";
    button.append("Count: ", label);
    root.append(button);

    text(label, count);
    on(button, "click", () => setCount((value) => value + 1));
  });
}
```

Read more in [Islands](../../docs/islands.md).
