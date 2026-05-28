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

## `when(parent, condition, render, fallback?, options?)`

An anchored conditional region. `when()` inserts a pair of comment anchors into
`parent` and renders `render` while `condition` is truthy, or `fallback` (if
given) while it is falsy, swapping the DOM between the anchors as the boolean
flips.

```js
when(
  panel,
  open,
  () => {
    const body = document.createElement("div");
    text(body, message);
    return body;
  },
  () => document.createTextNode("Closed"),
);
```

Behavior:

- `condition` may be a static boolean or a reactive accessor
- `render` and `fallback` return a `Node`, a `DocumentFragment`, a readonly
  array of nodes, or nothing
- the active branch runs inside its own owner scope; swapping disposes the
  outgoing branch's effects, cleanups, and DOM before the next branch renders
- it re-renders only when the boolean actually flips, so an upstream change that
  leaves the condition unchanged keeps the current branch and its state
- only the region between the anchors is touched; surrounding markup is left
  alone
- returns a cleanup that disposes the active branch and removes the anchors

Use `options.before` to insert the region before an existing child of `parent`
instead of appending it.

## `each(parent, list, key, render, options?)`

An anchored keyed list region. `each()` renders one scope per item of `list`
between comment anchors, then reconciles on every change: rows whose `key`
persists keep their DOM (moved when needed), new keys mount, and removed keys
dispose.

```js
each(
  list,
  todos,
  (todo) => todo.id,
  (todo) => {
    const li = document.createElement("li");
    text(li, todo.label); // rendered once per key
    return li;
  },
);
```

Behavior:

- `list` may be a static array or a reactive accessor
- `key(item, index)` gives each item a stable identity; keys must be unique
  within the list, as duplicate keys produce undefined reconciliation
- `render(item, index, key)` returns a `Node`, a `DocumentFragment`, a readonly
  array of nodes, or nothing, and runs once per key in list order
- identity comes from `key`, so a row survives reorders rather than being
  re-rendered; drive per-item updates with signals the render closes over
- each row runs inside its own owner scope; removing an item disposes that
  scope's effects, cleanups, and DOM
- reconciliation uses start/end synchronisation plus a keyed map for the middle;
  it favors correctness and linear common cases over minimal DOM moves
- returns a cleanup that disposes every row and removes the anchors

Use `options.before` to insert the list before an existing child of `parent`.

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
