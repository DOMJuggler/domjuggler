# Islands

The `islands` entry point discovers static HTML markers and activates matching
modules later. It is host-agnostic: any static-site generator or server can emit
the required attributes.

For island disposal and general lifecycle guidance, see
[Lifecycle and Cleanup](./lifecycle-and-cleanup.md).

## Public Surface

```js
import { createIslandRuntime } from "domjuggler/islands";
```

Public exports:

- `createIslandRuntime`
- `IslandActivationStrategy`
- `IslandInit`
- `IslandModule`
- `IslandRuntime`
- `IslandRuntimeOptions`

Internal helpers such as prop parsing, DOM scanning, and hydration scheduling
stay private.

## Markup Contract

Default markup:

```html
<div
  data-island="counter"
  data-client="visible"
  data-props='{"start":10}'
>
  <!-- Placeholder so a `visible` island has a real box before hydration. -->
  <p>Loading…</p>
</div>
```

Default attributes:

- `data-island`: module name
- `data-client`: activation strategy
- `data-props`: JSON props
- `data-media`: media query for `media` strategy

Only `data-island` is required. If `data-client` is missing, the runtime uses
`load`.

## Runtime Bootstrap

```js
import { createIslandRuntime } from "domjuggler/islands";

const runtime = createIslandRuntime({
  resolve: (name) => import(`/islands/${name}.js`),
});

const cleanup = runtime.start(document);
```

`resolve(name, element)` loads the island module. It can use any module loading
strategy your host supports.

## Island Module

```js
import { signal } from "domjuggler/core";
import { mount, on, text } from "domjuggler/dom";

// element is the island's own element, passed to init() by the runtime.
export function init(element, props) {
  const [count, setCount] = signal(props.start ?? 0);

  return mount(element, (root) => {
    // root is that same element, scoped for querying its children.
    root.innerHTML = `<button type="button">Count: <span></span></button>`;

    const button = root.querySelector("button"); // <button>
    const label = root.querySelector("span"); // <span>, the count readout

    if (!button || !label) {
      return;
    }

    text(label, count); // (node, signal)
    on(button, "click", () => setCount((value) => value + 1));
  });
}
```

The cleanup returned from `init()` is owned by the island runtime. Returning the
cleanup from `mount()` or `enhance()` is the usual pattern.

Whether an island uses `mount()` or `enhance()` is the same SSR-boundary choice
covered in the DOM guide: a marker that already contains server-rendered content
can `enhance(element, …)` to keep that content; an empty marker uses
`mount(element, …)` to render client-only. See
[Choosing `enhance()` vs `mount()`: the SSR boundary](./dom.md#choosing-enhance-vs-mount-the-ssr-boundary).

## Accepted Module Shapes

The runtime accepts:

```js
export function init(element, props) {}
```

```js
export default function init(element, props) {}
```

```js
export default {
  init(element, props) {},
};
```

## Activation Strategies

Supported values:

- `load`: activate after a queued task
- `idle`: activate through `requestIdleCallback` or a timeout fallback
- `visible`: activate when `IntersectionObserver` reports visibility
- `media`: activate when a media query matches

Example media island:

```html
<div
  data-island="mobile-menu"
  data-client="media"
  data-media="(max-width: 768px)"
></div>
```

### `visible` islands need a sized element

The `visible` strategy observes the island element with `IntersectionObserver`.
An **empty island element has zero height**, and a zero-area box is unreliable
with `IntersectionObserver` — it may never report as visible, so the island
never activates and its module is never fetched.

Give every `visible` (and any deferred) island server-rendered placeholder
content so the element has a real box before hydration:

```html
<!-- Activates and fetches its module only when scrolled into view. -->
<div data-island="chart" data-client="visible">
  <p>Loading chart…</p>
</div>
```

`mount()` clears the placeholder when the island activates, so it is replaced by
the island's own DOM. This is also the right progressive-enhancement shape: the
placeholder is visible before (and if) JavaScript runs. If you cannot ship
placeholder content, give the element a non-zero size another way (for example a
`min-height` in CSS).

## Runtime Methods

### `start(root?)`

Scans a root, schedules discovered islands, and returns cleanup for those
discovered islands.

```js
const cleanup = runtime.start(document);
```

### `scan(root?)`

Same scanning behavior as `start()`. Use it when new HTML is inserted later.

```js
results.append(fragment);
const cleanupInserted = runtime.scan(results);
```

### `hydrate(element)`

Hydrates one element immediately. If hydration fails, the same element can be
retried later.

```js
await runtime.hydrate(element);
```

### `destroy()`

Disposes everything tracked by the runtime: scheduled, pending, and active
islands.

```js
runtime.destroy();
```

## Error Handling

Background hydration scheduled by `start()` and `scan()` runs on its own — there
is no caller to catch a rejection — so failures are routed to an `onError`
handler instead of becoming unhandled rejections.

```js
const runtime = createIslandRuntime({
  resolve: (name) => import(`/islands/${name}.js`),
  onError: (error, element, name) => {
    reportToMonitoring(error, { island: name, element });
  },
});
```

`onError` receives the thrown value, the host element, and the resolved island
name (or `null` when the name could not be determined). It defaults to
`console.error`. The handler must not throw: depending on the failure it may run
synchronously during scheduling (a throwing `getStrategy` or `getMediaQuery`) or
from a promise continuation, and an exception from it is not caught.

It is invoked for every scheduled background failure:

- a rejected `resolve()`
- a thrown or rejected `init()`
- a throwing `getName`, `getProps`, `getStrategy`, or `getMediaQuery`
- a cleanup that throws while disposing a stale async init result

A direct `hydrate(element)` call is caller-owned: it rejects (or throws) to you
instead of going through `onError`, so you handle its failure at the call site.

```js
try {
  await runtime.hydrate(element);
} catch (error) {
  // handle the direct hydration failure here
}
```

Configuration errors from `scan()` itself (an invalid selector, or a root that
cannot be queried) bubble synchronously from `scan()` rather than through
`onError`, because they are not per-island hydration failures.

## Custom Markup

Use runtime options when your host emits different attributes.

```js
const runtime = createIslandRuntime({
  selector: "[data-widget]",
  getName: (element) => element.getAttribute("data-widget"),
  getProps: (element) => ({
    id: element.getAttribute("data-id"),
  }),
  getStrategy: () => "load",
  resolve: (name) => import(`/widgets/${name}.js`),
});
```

## Props

By default, props are parsed from `data-props` as JSON.

```html
<div data-island="counter" data-props='{"start":3}'></div>
```

Missing or invalid JSON falls back to an empty object.

## Cleanup

The runtime has three cleanup shapes:

```js
const cleanupPage = runtime.start(document);
cleanupPage();
```

```js
const cleanupFragment = runtime.scan(fragment);
cleanupFragment();
```

```js
runtime.destroy();
```

Island modules should return cleanup from `init()`.

```js
export function init(element) {
  return enhance(element, () => {
    // bindings, listeners, effects
  });
}
```

## Sharing State Across Islands

Use a normal ESM module.

```js
// counter-store.js
import { signal } from "domjuggler/core";

export const [count, setCount] = signal(0);
```

Every island that imports the same module URL shares the same signal closure.

## Lifecycle Guarantees

- multiple islands hydrate independently
- canceling scheduled `load` hydration prevents queued work from running
- explicit disposal cleans up active island teardown functions
- `destroy()` is idempotent
- a failed direct `hydrate()` attempt can be retried later
- stale async work is guarded by tokens internally
- scheduled background failures are reported through `onError`, while direct
  `hydrate()` failures reject to the caller
- `load`, `idle`, `visible`, and `media` strategies have browser-driven coverage,
  including `visible` activation on scroll and `media` match/no-match behavior
