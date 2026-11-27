# islands-basic

This example is the consolidated island lifecycle surface: static HTML marks
interactive regions, each island ships **useful server-rendered fallback
content**, and every activation strategy plus disposal, re-scan, visible error
reporting, and retry is demonstrated on one page.

## Run it

From the repository root:

```bash
npm run examples:dev
```

Then open the printed URL and go to `/islands-basic/`.

- **load** — the first counter activates as soon as the page is scanned.
- **idle** — the second counter (same module) activates through
  `requestIdleCallback`, with a two-second `idleTimeout`. Where the API is
  missing — Safari, at the time of writing — it activates on a near-eager
  timer instead, and the timeout does not apply.
- **media** — the third counter activates only once
  `(max-width: 700px)` matches; shrink the window to arm it.
- **visible** — `lazy-panel` is a separate module fetched close to view, using
  a `200px` `visibleRootMargin`. Open the **Network** tab and scroll to the
  bottom: you should see `lazy-panel.ts` requested shortly before it enters the
  viewport. The two modules are different
  on purpose; if they shared one, the second would hit the ES-module cache and
  you'd see no request.
- **dispose / re-scan / errors / retry** — buttons in the lifecycle section
  dispose everything the last scan scheduled, re-scan for fresh generations,
  and directly hydrate a `data-manual` island that fails on its first attempt.
  Failures appear in the on-page log (a polite live region), and pressing the
  button again retries.

The live files are [`index.html`](./index.html), the runtime bootstrap
[`islands.ts`](./islands.ts), and the island modules
[`islands/counter.ts`](./islands/counter.ts),
[`islands/flaky.ts`](./islands/flaky.ts), and
[`islands/lazy-panel.ts`](./islands/lazy-panel.ts).

## HTML

Each enhanced island carries its own real markup — a readable count and a
disabled button that hydration arms:

```html
<article>
  <h1>Static article</h1>

  <!-- activates on load; enhance() binds the existing nodes in place -->
  <div data-island="counter" data-props='{"start":3}'>
    <p role="status">Count: <span data-count>3</span></p>
    <button type="button" data-increment disabled>+1</button>
  </div>

  <!-- same module, deferred strategies -->
  <div data-island="counter" data-client="idle" data-props='{"start":40}'>…</div>
  <div
    data-island="counter"
    data-client="media"
    data-media="(max-width: 700px)"
    data-props='{"start":700}'
  >
    …
  </div>

  <!-- separate module, fetched only when scrolled into view; the placeholder
       shows until the island hydrates -->
  <div data-island="lazy-panel" data-client="visible">
    <p>Placeholder — not hydrated yet.</p>
  </div>
</article>

<script type="module" src="./islands.ts"></script>
```

## Runtime Bootstrap

The live implementation is [`islands.ts`](./islands.ts). This smaller,
self-contained sketch is checked against the public API:

```js verify
import { createIslandRuntime } from "domjuggler/islands";

// Real applications map these names to static dynamic-import expressions.
const modules = new Map([
  ["counter", async () => ({ init: () => undefined })],
]);

const runtime = createIslandRuntime({
  // data-manual islands opt out of scanning and are hydrated explicitly.
  selector: "[data-island]:not([data-manual])",
  idleTimeout: 2000,
  visibleRootMargin: "200px 0px",
  resolve: (name) => {
    const load = modules.get(name);
    if (!load) {
      throw new Error(`Unknown island: ${name}`);
    }
    return load();
  },
  // Scheduled (load/idle/visible/media) background failures are reported here,
  // defaulting to console.error. Reporting follows the generation's origin: a
  // hydrate() that starts its own generation rejects to its caller and never
  // reaches this handler, while one that activates or joins a scan-owned
  // generation reports here *and* rejects.
  onError: (error, _element, name) => {
    console.error(`Island "${name ?? "unknown"}" failed`, error);
  },
});

// The returned cleanup disposes exactly the generations this scan observed or
// created. Scan again to create fresh generations.
const cleanup = runtime.scan(document);

// Later, before removing or replacing the scanned document:
cleanup();
```

The live implementation contains the real dynamic-import registry, visible page
logging, lifecycle controls, explicit hydration, and retry behavior used by
this example.

## Island Module

```js
import { onCleanup, signal } from "domjuggler/core";
import { enhance, on, text } from "domjuggler/dom";

// data-props accepts any JSON value, so validate before reading fields.
function startCount(props) {
  if (!props || typeof props !== "object") return 0;
  const start = props.start;
  return typeof start === "number" && Number.isFinite(start) ? start : 0;
}

export function init(element, props) {
  const [count, setCount] = signal(startCount(props));

  // enhance() keeps the server-rendered fallback and binds it in place.
  return enhance(element, () => {
    const countEl = element.querySelector("[data-count]");
    const button = element.querySelector("[data-increment]");

    // A failing init() reaches the runtime's onError with this message.
    if (!countEl || !button) {
      throw new Error(
        "The counter island needs [data-count] and [data-increment] inside it.",
      );
    }

    button.disabled = false;
    onCleanup(() => {
      button.disabled = true;
    });

    text(countEl, count);
    on(button, "click", () => setCount((value) => value + 1));
  });
}
```

`lazy-panel` deliberately uses `mount()` instead: it replaces its placeholder,
and disposal leaves the mounted DOM in place rather than restoring it — the
contrast between the two ownership models is part of what this page teaches.

Read more in [Islands](../../docs/islands.md).
