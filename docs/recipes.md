# Recipes

These examples use only behavior that exists today.

## Counter In Existing HTML

```html
<section data-counter>
  <button type="button" data-dec>-1</button>
  <span data-count>0</span>
  <button type="button" data-inc>+1</button>
</section>
```

```js
import { signal } from "domjuggler/core";
import { enhance, on, text } from "domjuggler/dom";

const root = document.querySelector("[data-counter]");

if (root) {
  const [count, setCount] = signal(0);

  enhance(root, (scope) => {
    const label = scope.querySelector("[data-count]");
    const dec = scope.querySelector("[data-dec]");
    const inc = scope.querySelector("[data-inc]");

    if (!label || !dec || !inc) {
      return;
    }

    text(label, count);
    on(dec, "click", () => setCount((value) => value - 1));
    on(inc, "click", () => setCount((value) => value + 1));
  });
}
```

## Toggle With ARIA, Class, And Style

```html
<section data-disclosure>
  <button type="button" aria-expanded="false">Open</button>
  <div class="panel" style="width: 100%">Panel content</div>
</section>
```

```js
import { signal } from "domjuggler/core";
import { attr, classList, enhance, on, style, text } from "domjuggler/dom";

const root = document.querySelector("[data-disclosure]");

if (root) {
  const [open, setOpen] = signal(false);

  enhance(root, (scope) => {
    const button = scope.querySelector("button");
    const panel = scope.querySelector(".panel");

    if (!button || !panel) {
      return;
    }

    text(button, () => (open() ? "Close" : "Open"));
    attr(button, "aria-expanded", () => (open() ? "true" : "false"));
    classList(panel, () => ({ "is-open": open() }));
    style(panel, () => ({ "--panel-opacity": open() ? 1 : 0 }));

    on(button, "click", () => setOpen((value) => !value));
  });
}
```

## Disable A Button While Saving

Use `prop()` for live disabled state.

```js
import { signal } from "domjuggler/core";
import { enhance, on, prop, text } from "domjuggler/dom";

const [saving, setSaving] = signal(false);

enhance(form, (root) => {
  const button = root.querySelector("button[type='submit']");

  if (!button) {
    return;
  }

  prop(button, "disabled", saving);
  text(button, () => (saving() ? "Saving..." : "Save"));

  on(root, "submit", async (event) => {
    event.preventDefault();
    setSaving(true);

    try {
      await saveForm();
    } finally {
      setSaving(false);
    }
  });
});
```

## Many Buttons With One Listener

```html
<div data-toolbar>
  <button type="button" data-action="bold">Bold</button>
  <button type="button" data-action="italic">Italic</button>
  <button type="button" data-action="clear">Clear</button>
</div>
```

```js
import { enhance, on } from "domjuggler/dom";

enhance(document.querySelector("[data-toolbar]"), (root) => {
  on(root, "click", (event) => {
    const button = event.target.closest("button[data-action]");

    if (!button || !root.contains(button)) {
      return;
    }

    runAction(button.dataset.action);
  });
});
```

This creates one listener instead of one listener per button.

## Standalone Binding Outside A Scope

```js
import { signal } from "domjuggler/core";
import { on, text } from "domjuggler/dom";

const [count, setCount] = signal(0);

const stopText = text(label, count);
const stopClick = on(button, "click", () => setCount((value) => value + 1));

// Later:
stopText();
stopClick();
```

Outside `enhance()`, `mount()`, or `root()`, keep returned cleanups.

## Manual Timer Cleanup

```js
import { onCleanup } from "domjuggler/core";
import { enhance, text } from "domjuggler/dom";

enhance(clock, (root) => {
  const label = root.querySelector("time");

  if (!label) {
    return;
  }

  const id = setInterval(() => {
    text(label, new Date().toLocaleTimeString());
  }, 1000);

  onCleanup(() => {
    clearInterval(id);
  });
});
```

Use the same pattern for observers, sockets, subscriptions, and third-party
widgets.

## Shared State Across Entry Files Or Islands

Create one module that owns the signal.

```js
// counter-store.js
import { signal } from "domjuggler/core";

export const [count, setCount] = signal(0);
```

Use it from multiple entries.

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

ESM module identity shares the signal. There is no separate store API.

## Rescan Inserted Island HTML

```js
import { createIslandRuntime } from "domjuggler/islands";

const runtime = createIslandRuntime({
  resolve: (name) => import(`/islands/${name}.js`),
});

runtime.start(document);

async function insertResults() {
  const html = await fetch("/results").then((response) => response.text());
  const template = document.createElement("template");

  template.innerHTML = html;
  results.append(template.content);

  runtime.scan(results);
}
```

`scan()` accepts any `ParentNode`, so you can scan only the new subtree.

## Current `when()` And `each()` Baseline

These helpers are not DOM region operators yet, but they can still be useful as
one-shot value helpers.

```js
const label = when(
  isLoggedIn,
  () => "Account",
  () => "Sign in",
);

const names = each(
  users,
  (user) => user.id,
  (user) => user.name,
);
```

Do not use them expecting live DOM insertion, removal, or reordering yet.
