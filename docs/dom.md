# DOM Guide

The `dom` entry point contains helpers for attaching behavior to real DOM
nodes. It is enhancement-first: existing HTML stays in place unless you choose
`mount()`.

```js
import {
  attr,
  classList,
  each,
  enhance,
  mount,
  on,
  prop,
  style,
  text,
  when,
} from "domjuggler/dom";
```

## `enhance(root, setup)`

Use `enhance()` for existing HTML.

```js
const cleanup = enhance(root, (scope) => {
  text(scope.querySelector("[data-label]"), label);
  on(scope.querySelector("button"), "click", save);
});
```

Behavior:

- creates an owner scope
- runs setup immediately
- preserves existing children
- accepts setup callbacks that return nothing or return a cleanup function
- returns a cleanup function

Inside setup, `text`, `attr`, `prop`, `classList`, `style`, `on`, `effect`, and
`onCleanup` are owned by the enhancement scope.

## `mount(root, setup)`

Use `mount()` when JavaScript owns the container contents.

```js
const cleanup = mount(root, (scope) => {
  scope.innerHTML = `<button type="button">Save</button>`;
  on(scope.querySelector("button"), "click", save);
});
```

Behavior:

- clears existing children before setup
- then behaves like `enhance()`
- cleanup stops future work but does not restore old DOM
- if setup throws, cleared children are not restored

## `text(node, value)`

Sets `textContent`.

```js
text(label, "Ready");
text(label, () => `Count: ${count()}`);
```

Notes:

- static values are one-shot writes
- accessor values update reactively
- the target node's children are replaced with text
- outside an owner scope, keep the returned cleanup

## `attr(node, name, value)`

Sets or removes an attribute.

```js
attr(button, "aria-expanded", () => (open() ? "true" : "false"));
attr(button, "disabled", () => saving());
```

Removal rules:

- `false`, `null`, and `undefined` remove the attribute
- everything else is converted to string and set
- `""` sets an empty attribute

Use `attr()` for ARIA, `data-*`, metadata, and HTML attributes.

## `prop(node, name, value)`

Writes a DOM property.

```js
prop(input, "value", name);
prop(checkbox, "checked", enabled);
prop(button, "disabled", saving);
```

Use `prop()` for live DOM state such as `value`, `checked`, `disabled`,
`indeterminate`, and selection properties.

Rule of thumb:

- `attr()` changes markup attributes
- `prop()` changes live DOM object state

For a button disabled state, prefer `prop(button, "disabled", saving)` unless
you intentionally need the HTML attribute.

## `classList(node, value)`

Patches controlled class names while preserving unrelated classes.

```js
classList(panel, "is-open");
classList(panel, ["is-open", "from-keyboard"]);
classList(panel, () => ({
  "is-open": open(),
  "is-saving": saving(),
}));
```

Supported values:

- string: split by whitespace
- array of strings: each string is split by whitespace
- object map: truthy values add the key, falsy values remove the key

Only classes controlled by this binding are removed on later updates. Classes
that were already on the element from SSR or third-party code are preserved.

## `style(node, value)`

Patches controlled inline style properties while preserving unrelated inline
styles.

```js
style(panel, "opacity: 1; --state: open;");
style(panel, {
  color: "green",
  "font-size": "14px",
  "--panel-height": `${height()}px`,
  opacity: open() ? 1 : 0,
});
```

Supported values:

- CSS declaration string
- object of property names to string, number, null, or undefined

Notes:

- custom properties and kebab-case names use `setProperty`
- camelCase names are assigned directly
- `null` and `undefined` clear a controlled property
- numeric `0` is set as `"0"`, not cleared

## `on(target, type, handler, options)`

Adds an event listener and returns cleanup.

```js
on(button, "click", () => setOpen((value) => !value));
on(form, "submit", handleSubmit, { capture: true });
```

Inside `enhance()`, `mount()`, or `root()`, cleanup is automatic. Outside a
scope, keep and call the returned cleanup.

For many buttons, prefer event delegation:

```js
enhance(toolbar, (root) => {
  on(root, "click", (event) => {
    const button = event.target.closest("button[data-action]");

    if (!button || !root.contains(button)) {
      return;
    }

    runAction(button.dataset.action);
  });
});
```

## `when(condition, render, fallback?)`

Current behavior is one-shot.

```js
const result = when(
  isOpen,
  () => "open",
  () => "closed",
);
```

It evaluates the current condition once and returns the selected branch result.
It does not create an anchored DOM region yet.

## `each(items, key, render)`

Current behavior is one-shot.

```js
const rendered = each(
  items,
  (item) => item.id,
  (item, index, key) => `${index}:${key}:${item.label}`,
);
```

It maps the current array once and returns the rendered result array. It does
not reconcile DOM nodes yet.

## Static Values vs Accessors

All DOM write helpers use this rule:

- static value: write once, return no-op cleanup
- accessor value: create an effect, update when dependencies change, return
  effect cleanup

```js
text(label, "Ready"); // one-shot
text(label, () => status()); // reactive
```

Read next:

- [Lifecycle and Cleanup](./lifecycle-and-cleanup.md)
- [Recipes](./recipes.md)
