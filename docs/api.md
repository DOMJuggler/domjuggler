# API Reference

This is the public surface.

Entry points:

- `domjuggler`
- `domjuggler/core`
- `domjuggler/dom`
- `domjuggler/islands`
- `domjuggler/standalone` — the same public surface as `domjuggler`, packaged
  as one self-contained file for use without a bundler

The root entry re-exports the public APIs from the three layer entries.

The Core snippets are self-contained modules, type-checked against the real
public entry points by `npm run check:snippets`.

In the snippets, the **container** is the element you pass in as
the first argument to `enhance()` / `mount()` / `when()` / `each()` — named
`root` or `parent`, or for its markup like `panel` / `list` — and setup
callbacks keep using that name. **Child elements** such as `button` and
`label` are selected from it. `count`, `open`, `saving`, … are
**signals or values**, not DOM nodes. So in `text(label, count)` the first
argument is the node and the second is the value.

## Core

Import from `domjuggler/core`.

### `signal<T>(initial)`

Creates reactive state: a getter to read it and a setter to change it.

```js verify
import { signal } from "domjuggler/core";

const [count, setCount] = signal(0); // getter and setter, starting at 0

count(); // 0

setCount(5); // set a value
setCount((current) => current + 1); // or compute it from the current one: 6
setCount(6); // an equal value (by Object.is) notifies nothing

const stored = setCount(10); // the setter returns the value after the write: 10

// A signal can hold a function too. Wrap it when you set it, because the
// setter calls any function it gets:
const [onSave, setOnSave] = signal(() => {}); // starts as an empty function
const save = () => console.log("saved");

setOnSave(() => save); // stores save; setOnSave(save) would run save now
onSave()(); // logs "saved"
```

- Reading it inside `effect()`, `memo()`, or a binding subscribes to it.
- Objects and arrays notify only when replaced, as in
  `setItems((items) => [...items, item])`; `items().push(item)` notifies
  nothing.
- In TypeScript, give the type when values can be wider than the initial one:
  `signal<User | null>(null)`.

More: [Core reactivity](./core.md#signalinitial) ·
[TypeScript](./typescript.md#signals-are-generic)

### `memo<T>(fn)`

Creates a cached value derived from signals. It computes on its first read, and
again only after something it read has changed.

```js verify
import { memo, signal } from "domjuggler/core";

const [count, setCount] = signal(1);

const doubled = memo(() => {
  console.log("computing");
  return count() * 2;
}); // logs nothing yet

doubled(); // logs "computing", returns 2
doubled(); // logs nothing, returns 2 from the cache
setCount(5); // the memo waits for the next read
doubled(); // logs "computing", returns 10
```

- `memo()` returns no cleanup: a memo created outside `enhance()`, `mount()`,
  or `root()` stays subscribed to its signals for as long as they live.
- Only reads before the first `await` are tracked, so keep it synchronous.
- Keep it pure: write signals or dispose scopes in an `effect()` or an event
  handler instead. A memo that does either still runs, but which value its
  readers see is not promised.
- When the new result is equal (by `Object.is`), nothing that reads it reruns.

More: [Core reactivity](./core.md#memofn) ·
[Standalone Memo Lifetime](./lifecycle-and-cleanup.md#standalone-memo-lifetime)

### `effect(fn)`

Runs a function now, and again each time a signal or memo it read changes.

```js verify
import { effect, onCleanup, signal } from "domjuggler/core";

const [count, setCount] = signal(0);

const stop = effect(() => {
  console.log(count());
}); // the effect runs right away: logs 0

setCount(1); // the effect reruns: logs 1
stop(); // disposes the effect
setCount(2); // the effect is disposed: nothing logs

// Cleanup runs before each rerun and when the effect is disposed:
const [delay, setDelay] = signal(1000);

const stopTicking = effect(() => {
  const id = setInterval(() => console.log("tick"), delay());
  onCleanup(() => clearInterval(id)); // or: return () => clearInterval(id);
}); // the effect runs right away: starts a 1000 ms timer

setDelay(500); // cleanup clears that timer, then the rerun starts a 500 ms one
stopTicking(); // disposes the effect: cleanup clears the 500 ms timer
```

- Inside `enhance()`, `mount()`, or `root()` it is disposed with that scope;
  outside one, keep the cleanup it returns.
- The callback must be synchronous.
- If it throws, it is disposed and never runs again, so guard inside it:
  `data()?.name ?? ""`.

More: [Core reactivity](./core.md#effectfn) ·
[Effects that throw are disposed](./core.md#effects-that-throw-are-disposed)

### `batch(fn)`

Groups writes so effects run once, after the last write.

```js verify
import { batch, effect, signal } from "domjuggler/core";

const [first, setFirst] = signal("Ada");
const [last, setLast] = signal("Lovelace");

effect(() => {
  console.log(`${first()} ${last()}`);
}); // the effect runs right away: logs "Ada Lovelace"

setFirst("Grace"); // the effect reruns at once: logs "Grace Lovelace"
setLast("Hopper"); // the effect reruns again: logs "Grace Hopper"

batch(() => {
  setFirst("Alan");
  setLast("Turing");
}); // the effect reruns once, after both writes: logs "Alan Turing"

const name = batch(() => {
  setFirst("Ada");
  return first(); // reads inside see the new value: "Ada"
}); // the effect reruns: logs "Ada Turing"; batch() returns "Ada"
```

- Batches can nest; effects run when the outermost one ends.
- The batch ends when the callback returns, so writes after an `await` are not
  batched.

More: [Core reactivity](./core.md#batchfn) ·
[Update timing](./core.md#update-timing)

### `untrack(fn)`

Reads signals without making the running effect or memo depend on them.

```js verify
import { effect, signal, untrack } from "domjuggler/core";

const [page, setPage] = signal("/home");
const [user, setUser] = signal("Ada");

effect(() => {
  const name = untrack(user); // read, but not tracked
  console.log(`${name} viewed ${page()}`);
}); // the effect runs right away: logs "Ada viewed /home"

setUser("Grace"); // the effect does not rerun: user is not tracked
setPage("/docs"); // the effect reruns: logs "Grace viewed /docs"

// For more than one read, pass an arrow. untrack() returns its result:
const visit = untrack(() => `${user()} on ${page()}`); // "Grace on /docs"
```

- Only reads made while the callback runs are untracked, not reads after an
  `await`.
- It does not change the scope: `onCleanup()` inside it still registers with
  the surrounding one.

More: [Core reactivity](./core.md#untrackfn)

### `root(fn)`

Creates a scope for reactive work that is not tied to an element. Disposing it
stops everything created inside.

```js verify
import { effect, onCleanup, root, signal } from "domjuggler/core";

const [count, setCount] = signal(0);

const stop = root((dispose) => {
  effect(() => console.log(count())); // logs 0, then each new count
  const id = setInterval(() => setCount((n) => n + 1), 1000);
  onCleanup(() => clearInterval(id));

  return dispose; // root() returns whatever the callback returns
});

// Later, when the work is no longer needed:
stop(); // disposes the effect and clears the interval

// Return more than dispose when the caller needs it:
const session = root((dispose) => {
  const [user, setUser] = signal("guest");
  effect(() => console.log(`user: ${user()}`)); // logs "user: guest"
  return { setUser, dispose };
});

session.setUser("Ada"); // the effect reruns: logs "user: Ada"
session.dispose(); // disposes the effect
```

- A function returned from the callback is not run as cleanup, unlike an
  `enhance()` setup's; register cleanup with `onCleanup()`.
- The callback must be synchronous. After `dispose()`, creating an effect,
  memo, root, or cleanup in it throws.
- The callback runs untracked: a signal read directly in it never reruns the
  effect or memo that created the root. Effects and bindings inside the root
  still track their own reads.
- A `root()` created inside another scope is disposed with that scope too.

More: [Core reactivity](./core.md#rootfn) ·
[Where `root()` fits](./dom.md#where-root-fits)

### `onCleanup(cleanup)`

Registers a function to run when the current scope or effect is cleaned up.

```js verify
import { effect, onCleanup, root, signal } from "domjuggler/core";
import { enhance, when } from "domjuggler/dom";

const widget = document.createElement("div");
const panel = document.createElement("section");
const tick = () => console.log("tick");

const [delay, setDelay] = signal(1000);

// In an effect: runs before each rerun, and when the effect is disposed.
const stopTicking = effect(() => {
  const id = setInterval(tick, delay());
  onCleanup(() => clearInterval(id));
});
setDelay(500); // cleanup clears that timer, then the rerun starts a 500 ms one

// In enhance() or mount(): runs when the cleanup they return is called.
const stopWidget = enhance(widget, () => {
  const id = setInterval(tick, 1000);
  onCleanup(() => clearInterval(id));
});

const [open, setOpen] = signal(true);

// In a when() branch or an each() row: runs when that branch or row is removed.
const stopPanel = when(panel, open, () => {
  const id = setInterval(tick, 1000);
  onCleanup(() => clearInterval(id));
});
setOpen(false); // the branch is removed: its cleanup clears its timer

// In root(): runs when the root is disposed.
const stopSession = root((dispose) => {
  const id = setInterval(tick, 1000);
  onCleanup(() => clearInterval(id));
  return dispose;
});

// Anywhere else it does nothing: here at the top level, after an await, in an
// event handler, or directly in an island's init().
onCleanup(() => {});
```

- In an island, call `onCleanup()` inside the `enhance()` or `mount()` setup
  that `init()` returns.
- Cleanups in one scope run last registered first.
- Cleanups run untracked and outside any scope, so `onCleanup()` called inside
  a cleanup does nothing.

More: [Core reactivity](./core.md#oncleanupcleanup) ·
[Lifecycle and Cleanup](./lifecycle-and-cleanup.md)

### Core Types

- `Cleanup = () => void`
- `Accessor<T> = () => T`
- `Setter<T>` — a value or an updater; a function value is passed wrapped
- `MaybeAccessor<T> = T | Accessor<T>` — a function is always the accessor, so
  a function-valued `T` is passed as `() => fn`

## DOM

Import from `domjuggler/dom`.

The bindings (`text`, `attr`, `prop`, `classList`, `style`) write a plain value
once, and keep a signal's or function's value up to date. Every helper here
returns a cleanup: inside `enhance()`, `mount()`, or `root()` it runs with that
scope; outside one, keep it and call it yourself.

Each example starts with the HTML it works on. The examples assume that HTML is
on the page, so they skip the null checks a real script should keep.

### `enhance(root, setup)`

Adds behavior to existing HTML. It keeps the element's children, runs `setup`
right away, and returns a cleanup that stops everything `setup` started.

```html
<div id="counter">
  <button>+1</button>
  <span>0</span>
</div>

<article class="card">First card</article>
<article class="card">Second card</article>
```

```js
import { signal } from "domjuggler/core";
import { enhance, on, text } from "domjuggler/dom";

const counter = document.querySelector("#counter");
const button = counter.querySelector("button");
const label = counter.querySelector("span");
const [count, setCount] = signal(0);

const stop = enhance(counter, () => {
  text(label, count);
  on(button, "click", () => setCount((n) => n + 1));

  const id = setInterval(() => console.log("autosave", count()), 5000);
  return () => clearInterval(id); // a returned function runs as cleanup
}); // setup runs right away; counter keeps its button and label

stop(); // stops the binding, removes the listener, and clears the timer

// setup also receives root, so one function can enhance many elements:
function setupCard(card) {
  on(card, "click", () => card.classList.toggle("is-open"));
}
for (const card of document.querySelectorAll(".card")) {
  enhance(card, setupCard);
}
```

- `setup` must be synchronous: returning a Promise throws a `TypeError`.
- `setup` runs untracked, like a `root()` callback: reading a signal directly
  in it never reruns an enclosing effect, so use bindings for values that
  change.
- An `enhance()` or `mount()` created inside another scope is cleaned up with
  that scope.

More: [DOM Guide](./dom.md#enhanceroot-setup) ·
[`enhance()` or `mount()`](./dom.md#choosing-enhance-vs-mount-the-ssr-boundary)

### `mount(root, setup)`

Renders content the script owns. It removes the element's children, then works
like `enhance()`.

```html
<main id="app">
  <p>Loading…</p>
</main>
```

```js
import { signal } from "domjuggler/core";
import { mount, on, text } from "domjuggler/dom";

const app = document.querySelector("#app");
const [count, setCount] = signal(0);

const stop = mount(app, () => {
  const button = document.createElement("button");
  button.type = "button";
  app.append(button);

  text(button, () => `Clicked ${count()} times`);
  on(button, "click", () => setCount((n) => n + 1));
}); // "Loading…" is removed first; app now holds only the button

stop(); // stops the binding and the listener; the button stays, inert
```

- `stop()` does not clear `root` or bring back its old children; only `when()`
  and `each()` regions remove their own content.
- If `setup` throws, the removed children are not restored.
- `setup` receives `root`, may return a cleanup, must be synchronous, and runs
  untracked, as in `enhance()`.

More: [DOM Guide](./dom.md#mountroot-setup) ·
[`enhance()` or `mount()`](./dom.md#choosing-enhance-vs-mount-the-ssr-boundary)

### `text(node, value)`

Sets a node's text, replacing all of its children.

```html
<h2 id="heading"></h2>
<span id="badge"></span>
<p id="summary"></p>
```

```js
import { signal } from "domjuggler/core";
import { text } from "domjuggler/dom";

const heading = document.querySelector("#heading");
const badge = document.querySelector("#badge");
const summary = document.querySelector("#summary");
const [unread, setUnread] = signal(3);

text(heading, "Inbox"); // a plain value is written once
const stopBadge = text(badge, unread); // a signal keeps it updated: "3"
text(summary, () => `${unread()} unread`); // a function can format: "3 unread"

setUnread(4); // both bindings update: badge "4", summary "4 unread"
stopBadge(); // badge stops following unread; it keeps showing "4"

text(heading, unread()); // unread() is the value now: "4", written once
```

- `null` and `undefined` write an empty string; other values go through
  `String()`.
- It replaces every child of `node`, so point it at an element that holds only
  text, like a `<span>`.

More: [DOM Guide](./dom.md#textnode-value) ·
[Static values vs accessors](./dom.md#static-values-vs-accessors)

### `attr(node, name, value)`

Sets an attribute, or removes it when the value is `false`, `null`, or
`undefined`.

```html
<a id="docs">Docs</a>
<button id="save">Save</button>
<button id="menu">Menu</button>
```

```js
import { signal } from "domjuggler/core";
import { attr } from "domjuggler/dom";

const link = document.querySelector("#docs");
const saveButton = document.querySelector("#save");
const menuButton = document.querySelector("#menu");
const [saving, setSaving] = signal(false);
const [open, setOpen] = signal(false);

attr(link, "href", "/docs"); // a plain value is written once: href="/docs"
attr(link, "data-count", 3); // other values become strings: data-count="3"
attr(link, "download", ""); // an empty string sets an empty attribute

attr(saveButton, "disabled", saving); // false: no disabled attribute
setSaving(true); // the binding adds it: disabled="true"

attr(menuButton, "aria-expanded", () => String(open())); // sets "false"
setOpen(true); // the binding updates it: aria-expanded="true"
```

- ARIA states treat `"false"` as a value, so pass a string, as above: the
  boolean `false` would remove `aria-expanded`.
- For state the user can change, like `value` and `checked`, use `prop()`.

More: [DOM Guide](./dom.md#attrnode-name-value) ·
[`attr()` or `prop()`](./dom.md#propnode-name-value)

### `prop(node, name, value)`

Sets a property on the element object, as `input.value = "Ada"` does.

```html
<input id="name">
<input id="notify" type="checkbox">
```

```js
import { signal } from "domjuggler/core";
import { prop } from "domjuggler/dom";

const input = document.querySelector("#name");
const checkbox = document.querySelector("#notify");
const [name, setName] = signal("Ada");
const [muted, setMuted] = signal(false);

prop(input, "placeholder", "Your name"); // a plain value is written once
prop(input, "value", name); // a signal keeps it updated: the field shows "Ada"
setName("Grace"); // the binding updates the field: "Grace"

prop(checkbox, "checked", () => !muted()); // any type, from a function: true
setMuted(true); // the binding unchecks the checkbox
```

- A function you pass is called for the value, so to assign a function itself,
  return it from an arrow: `prop(picker, "onSelect", () => handleSelect)`.
- In TypeScript, `name` must be a property of `node`, and the value must fit
  its type.

More: [DOM Guide](./dom.md#propnode-name-value) ·
[Function-valued properties](./dom.md#function-valued-properties)

### `classList(node, value)`

Adds and removes the classes it controls, and leaves the element's other classes
alone.

```html
<section id="panel" class="card"></section>
```

```js
import { signal } from "domjuggler/core";
import { classList } from "domjuggler/dom";

const panel = document.querySelector("#panel"); // its "card" class stays
const [open, setOpen] = signal(false);
const [theme, setTheme] = signal("light");

classList(panel, "shadow rounded"); // a string: adds shadow and rounded
classList(panel, ["wide", "tall"]); // an array of class names

// A map adds a class while its value is truthy, and removes it while falsy:
classList(panel, () => ({ "is-open": open() }));
setOpen(true); // the binding adds is-open

classList(panel, () => `theme-${theme()}`); // a function: adds theme-light
setTheme("dark"); // the binding swaps theme-light for theme-dark
```

- Strings and map keys are split on whitespace, so
  `{ "is-open is-visible": open() }` controls both classes.
- When two keys name the same class, the last one wins.

More: [DOM Guide](./dom.md#classlistnode-value)

### `style(node, value)`

Sets the inline styles it controls, and leaves the element's other inline styles
alone.

```html
<section id="panel" style="margin: 8px"></section>
```

```js
import { signal } from "domjuggler/core";
import { style } from "domjuggler/dom";

const panel = document.querySelector("#panel"); // its margin stays
const [height, setHeight] = signal(120);
const [open, setOpen] = signal(true);

style(panel, { color: "green", fontSize: "14px" }); // written once
style(panel, () => ({
  "--panel-height": `${height()}px`, // custom properties and kebab-case work
  opacity: open() ? 1 : 0, // numbers are written as they are, with no unit
  display: open() ? null : "none", // null or undefined clears a property
}));

setHeight(200); // the binding updates --panel-height: "200px"
setOpen(false); // the binding sets opacity: 0 and display: none
```

- Give lengths as strings with a unit, like `"14px"`: `width: 10` sets nothing.
- A property left out of a later value is cleared.
- In TypeScript, narrow a `querySelector()` result first: a bare `Element` has
  no `style`.

More: [DOM Guide](./dom.md#stylenode-value) ·
[DOM bindings in TypeScript](./typescript.md#dom-bindings)

### `on(target, type, handler, options?)`

Adds an event listener, and returns a cleanup that removes it.

```html
<button id="save">Save</button>
```

```js
import { on } from "domjuggler/dom";

const button = document.querySelector("#save");
const save = () => console.log("saved");

const stop = on(button, "click", save); // a click runs save
stop(); // removes the listener

on(button, "click", save, { once: true }); // options as in addEventListener()
on(button, "focus", save, true); // true means { capture: true }
on(window, "resize", () => console.log(innerWidth)); // any event target works

on(button, "click", function () {
  console.log(this === button); // true: a function handler gets the target
});

// An object with a handleEvent() method works too:
on(button, "click", { handleEvent: (event) => console.log(event.type) });
```

- Every call adds its own listener, even with the same handler, so remove it
  with its cleanup, not `removeEventListener()`.
- The `once` option and an aborted `signal` remove it too, as with
  `addEventListener()`.
- For many similar elements, add one listener to their container instead.

More: [DOM Guide](./dom.md#ontarget-type-handler-options) ·
[Event types in TypeScript](./typescript.md#events-infer-native-event-types)

### `when(parent, condition, render, fallback?, options?)`

Shows one piece of content while a condition is truthy, and another while it is
falsy.

```html
<p id="greeting"><a href="/help">Help</a></p>
```

```js
import { signal } from "domjuggler/core";
import { when } from "domjuggler/dom";

const greeting = document.querySelector("#greeting");
const help = greeting.querySelector("a");
const [loggedIn, setLoggedIn] = signal(false);

const stop = when(
  greeting, // the element the content goes into
  loggedIn, // the condition: a signal, a function, or a plain value
  () => document.createTextNode("Welcome back! "), // while it is truthy
  () => document.createTextNode("Please log in. "), // optional: while falsy
  { before: help }, // optional: put the content before an existing child
); // greeting shows "Please log in. Help"

setLoggedIn(true); // the region swaps it: "Welcome back! Help"
stop(); // removes the content and the region's two comment markers
```

- `render` and `fallback` return a node, a fragment, an array of nodes, or
  nothing. They run untracked, so put changing values in bindings such as
  `text()` inside them.
- Each branch is its own scope: swapping it out cleans up everything it
  created, before its bindings can see the change.
- To pass `options` without a fallback, give `undefined` as the fallback.
- If any callback throws, the region stops updating for good.

More: [DOM Guide](./dom.md#whenparent-condition-render-fallback-options) ·
[Region parents](./dom.md#region-parents) ·
[Region failures](./dom.md#region-failures)

### `each(parent, list, key, render, options?)`

Renders one row per item, and updates the rows by key when the list changes.

```html
<ul id="todos">
  <li class="add">+ Add a task</li>
</ul>
```

```js
import { signal } from "domjuggler/core";
import { each, text } from "domjuggler/dom";

const list = document.querySelector("#todos");
const addRow = list.querySelector(".add");
const [todos, setTodos] = signal([
  { id: 1, label: "Buy milk" },
  { id: 2, label: "Walk the dog" },
]);

const stop = each(
  list, // the element the rows go into
  todos, // the list: a signal, a function, or a plain array
  (todo) => todo.id, // key(item, index): a unique id that stays with the item
  (todo, index, id) => {
    const li = document.createElement("li");
    li.dataset.id = String(id); // the key: fixed for the row's lifetime
    // todo() and index() are live: they follow the list
    text(li, () => `${index() + 1}. ${todo().label}`);
    return li;
  }, // runs once per new key
  { before: addRow }, // optional: put the rows before an existing child
); // the list shows "1. Buy milk", "2. Walk the dog", "+ Add a task"

setTodos([
  { id: 2, label: "Walk the dog" },
  { id: 1, label: "Buy oat milk" },
]); // the region reorders the same two rows; row 1 shows "2. Buy oat milk"

setTodos([{ id: 2, label: "Walk the dog" }]); // the region removes row 1
stop(); // removes every row and the region's two comment markers
```

- Keys must be unique: a duplicate throws, and on a later update it stops the
  list for good.
- Set a new array to update the list, as in `setTodos([...todos(), todo])`;
  changing the array in place notifies nothing.
- As in `when()`, `render` runs untracked, each row is its own scope, and a
  throwing callback stops the region for good.
- Markup already in `parent` is not reused: keep server-rendered rows and
  `enhance()` them instead.

More: [DOM Guide](./dom.md#eachparent-list-key-render-options) ·
[Server-rendered lists](./dom.md#server-rendered-lists) ·
[Region failures](./dom.md#region-failures)

### DOM Types

- `DomSetup<T>` — a setup function declared on its own, as in
  `enhance(card, setupCard)`
- `DomContent` — a `Node`, a `DocumentFragment`, a readonly array of nodes,
  `null`, or `undefined`
- `DomContentResult` — `DomContent | void`, what a `when()` or `each()` render
  returns; the `void` lets a declared function with no `return` compile
- `RegionOptions` — `{ before?: Node | null }`
- `ClassListValue` — a string, a readonly string array, or a map of class names
  to `boolean | null | undefined`
- `StyleValue` — a map of property names to strings, numbers, `null`, or
  `undefined`

## Islands

Import from `domjuggler/islands`.

An island is an element whose HTML names a module, as in
`<div data-island="counter">`. The runtime finds these elements, loads each
one's module when its `data-client` says to, and calls the module's `init()`.

As in the DOM section, each example starts with the HTML it works on and skips
null checks.

### `createIslandRuntime(options)`

Creates the runtime that finds islands in the page, loads their modules, and
starts them.

```html
<div data-island="counter" data-props='{"start": 5}'>
  <button>+1</button>
  <span>5</span>
</div>
```

```js verify
// islands.js
import { createIslandRuntime } from "domjuggler/islands";

export const runtime = createIslandRuntime({
  // resolve() gets the data-island name: "counter". The name comes from the
  // page, so check it before it becomes an import:
  resolve: (name) => {
    if (!/^[a-z0-9-]+$/.test(name)) {
      throw new Error(`Invalid island name: ${name}`);
    }
    return import(`./islands/${name}.js`);
  },
}); // nothing starts yet: scan() and hydrate() start islands
```

- Only `resolve` is required. It also gets the element, as
  `resolve(name, element)`. The other options are under
  [Runtime Options](#runtime-options).
- Keep the start of the import path relative, as in `./islands/${name}.js`, so
  Vite builds a chunk for each island, and end it with your island files'
  extension: `.ts` for TypeScript, or Vite finds none of them. An absolute
  `/islands/…` path is for a static host with no build step.

More: [Runtime Bootstrap](./islands.md#runtime-bootstrap) ·
[Resolver Specifiers](./islands.md#resolver-specifiers) ·
[Untrusted names and props](./islands.md#treat-island-names-and-props-as-untrusted)

### Runtime Options

Every option but `resolve` is optional. Without them, the runtime reads the
`data-island`, `data-props`, `data-client`, and `data-media` attributes.

```html
<div data-island="counter" data-props='{"start": 5}'>
  <button>+1</button>
  <span>5</span>
</div>
<div
  data-island="mobile-menu"
  data-client="media"
  data-media="(max-width: 768px)"
></div>
```

```js
import { createIslandRuntime } from "domjuggler/islands";

const runtime = createIslandRuntime({
  // Required: loads the module for a name, after checking the name.
  resolve: (name) => {
    if (!/^[a-z0-9-]+$/.test(name)) {
      throw new Error(`Invalid island name: ${name}`);
    }
    return import(`./islands/${name}.js`);
  },

  // These values are the defaults, so passing them changes nothing. Write your
  // own to read HTML that uses other attributes:
  selector: "[data-island]",
  getName: (element) => element.getAttribute("data-island"),
  getProps: (element) =>
    JSON.parse(element.getAttribute("data-props") ?? "{}"),
  getStrategy: (element) => element.getAttribute("data-client") ?? "load",
  getMediaQuery: (element) => element.getAttribute("data-media"),
  onError: (error, element, name) => console.error(error, element, name),

  // Without these two, an "idle" island has no time limit, and a "visible"
  // island starts when it enters the viewport:
  idleTimeout: 2000, // an "idle" island waits at most 2000 ms
  visibleRootMargin: "200px", // a "visible" island starts 200px early
});

runtime.scan(); // counter starts right away, mobile-menu when the query matches
```

- `getStrategy` must return `"load"`, `"idle"`, `"visible"`, or `"media"`. Any
  other value is reported to `onError`, and that island does not start. In
  TypeScript, an attribute value is typed `string`, so cast it with
  `as IslandActivationStrategy`. The runtime still checks it.
- `onError` gets the failures of scanned islands. It must not throw: nothing
  catches what it throws.
- The runtime calls these callbacks untracked and outside any scope, even when
  `scan()` runs inside an `effect()`.
- Where the browser has no `requestIdleCallback`, an `idle` island starts on a
  short timer, and `idleTimeout` does not apply.
- In TypeScript, a concrete props type, as in
  `createIslandRuntime<CounterProps>()`, requires `getProps`.

More: [Custom Markup](./islands.md#custom-markup) ·
[Error Handling](./islands.md#error-handling) ·
[Typing Islands](./typescript.md#typing-islands)

### `runtime.scan(root?)`

Finds the islands in `root`, or in the whole document, and schedules each one
to start as its `data-client` says. Returns a cleanup that stops the islands
this call found.

```html
<div data-island="counter">
  <button>+1</button>
  <span>0</span>
</div>
<div data-island="search" data-client="idle"></div>
<div data-island="comments" data-client="visible"></div>
<div
  data-island="menu"
  data-client="media"
  data-media="(max-width: 600px)"
></div>

<section id="results"></section>
<template id="result">
  <div data-island="rating" data-props='{"stars": 4}'></div>
</template>
```

```js
import { runtime } from "./islands.js"; // the module that creates the runtime

const stop = runtime.scan(); // the runtime schedules every island on the page:
// counter starts right away: without data-client, the strategy is "load"
// search starts when the browser is idle
// comments starts when it scrolls into view
// menu starts when its media query matches

// HTML added later needs its own scan:
const results = document.querySelector("#results");
const template = document.querySelector("#result");
results.append(template.content.cloneNode(true));
const stopResults = runtime.scan(results); // the runtime starts the rating

// Later, when these islands are no longer needed:
stopResults(); // the runtime stops only the islands this scan found
stopResults(); // already stopped: nothing happens
stop(); // the runtime stops the rest, started or still waiting
```

- Scanning the same HTML again is safe: an island does not start twice.
- An island whose element leaves the page before it starts is cancelled. One
  that is already running keeps running, so stop it before you remove its
  element.
- Inside `enhance()`, `mount()`, or `root()`, register the cleanup, as in
  `onCleanup(runtime.scan(view))`: the scope does not stop it for you.
- An empty or misspelled `data-client` is reported to `onError`, and that island
  does not start.

More: [`scan()` in the Islands Guide](./islands.md#scanroot) ·
[Activation Strategies](./islands.md#activation-strategies) ·
[Islands That Contain Islands](./islands.md#islands-that-contain-islands)

### `runtime.hydrate(element)`

Starts one island now, whatever its `data-client` says. Returns a promise that
resolves once the island is running.

```html
<div id="chart" data-island="chart" data-client="visible">
  <p>Loading chart…</p>
</div>
```

```js
import { runtime } from "./islands.js"; // the module that creates the runtime

const chart = document.querySelector("#chart");

try {
  await runtime.hydrate(chart); // the runtime starts chart now, visible or not
} catch (error) {
  console.error(error); // a failed hydrate() rejects; onError is not called
}

await runtime.hydrate(chart); // chart is already running: nothing happens
runtime.dispose(chart); // hydrate() returns no cleanup: dispose() stops it
```

- After a failure, calling `hydrate()` again retries.
- An island disposed before it starts never starts, and its promise resolves
  rather than rejects, unless its module was already loading: then a failed
  load still rejects it, and a load that never settles leaves it pending.
- It skips the check that the element is in the page, so an island can start
  before you insert its element.
- If a `scan()` found the element first, the island stays that scan's: its
  cleanup stops it, and a failure also reaches `onError`.
- Inside `enhance()` or `mount()`, register
  `onCleanup(() => runtime.dispose(element))`: the scope does not stop it.

More: [`hydrate()` in the Islands Guide](./islands.md#hydrateelement) ·
[Error Handling](./islands.md#error-handling)

### `runtime.dispose(element)`

Stops the island on one element, whichever call started it. A pending start is
cancelled, and a running island's cleanup runs.

```html
<div id="chart" data-island="chart" data-client="visible">
  <p>Loading chart…</p>
</div>
```

```js
import { runtime } from "./islands.js"; // the module that creates the runtime

const chart = document.querySelector("#chart");

runtime.scan(); // the runtime waits for chart to scroll into view
runtime.dispose(chart); // the runtime cancels that wait: chart does not start

await runtime.hydrate(chart); // the runtime starts chart now
runtime.dispose(chart); // the runtime runs the cleanup chart's init() returned
runtime.dispose(chart); // nothing is left to stop: nothing happens

chart.remove(); // remove the element after disposing its island, not before
```

- The runtime does not notice removed elements: one removed while its island
  runs keeps that island running, and in memory.
- A `scan()` cleanup that found the element skips it afterwards.
- A module that is still loading is not aborted, but it can no longer start the
  island.
- To stop many islands at once, call the cleanup `scan()` returned, or
  `destroy()`.

More: [`dispose()` in the Islands Guide](./islands.md#disposeelement) ·
[Cleanup](./islands.md#cleanup)

### `runtime.destroy()`

Stops every island the runtime has found or started: pending starts are
cancelled, and running islands' cleanups run.

```html
<div data-island="counter">
  <button>+1</button>
  <span>0</span>
</div>
<div data-island="comments" data-client="visible"></div>
```

```js
import { runtime } from "./islands.js"; // the module that creates the runtime

runtime.scan(); // the runtime starts counter, and waits for comments to show

// Later, when the page's islands are no longer needed:
runtime.destroy(); // the runtime runs counter's cleanup; comments never starts
runtime.destroy(); // nothing is left: nothing happens
```

- It also stops islands that `hydrate()` started.
- As with `dispose()`, a module still loading can no longer start its island.
- The runtime keeps working: a later `scan()` or `hydrate()` starts islands
  again.

More: [`destroy()` in the Islands Guide](./islands.md#destroy) ·
[Cleanup](./islands.md#cleanup)

### Island Modules

An island module exports `init(element, props)`, by name or as its default
export. The runtime calls it with the island's element and its props.

```html
<div data-island="counter" data-props='{"start": 5}'>
  <button>+1</button>
  <span>5</span>
</div>
```

```js verify
// islands/counter.js
import { signal } from "domjuggler/core";
import { enhance, on, text } from "domjuggler/dom";

export function init(element, props) {
  // props is the parsed data-props, and can be any JSON: check it first
  const start = typeof props?.start === "number" ? props.start : 0;
  const [count, setCount] = signal(start);
  const button = element.querySelector("button");
  const label = element.querySelector("span");

  // enhance() keeps the HTML; the runtime runs its cleanup to stop the island
  return enhance(element, () => {
    text(label, count);
    on(button, "click", () => setCount((n) => n + 1));
  });
}

// A default export works too: export default function init(element, props) {}
```

- `init()` must be synchronous, and return a cleanup, `null`, or `undefined`.
  Anything else, a Promise included, is reported as a failure.
- An `onCleanup()` called directly in `init()` does nothing: register cleanups
  inside the `enhance()` or `mount()` setup.
- Without `data-props`, `props` is `{}`. Malformed JSON, or an empty
  attribute, is reported as a failure, and `init()` does not run.
- Use `enhance()` to keep the element's HTML, or `mount()` to replace a
  placeholder.

More: [Island Module](./islands.md#island-module) ·
[Accepted Module Shapes](./islands.md#accepted-module-shapes) ·
[Props](./islands.md#props)

### Islands Types

- `IslandActivationStrategy` — `"load"`, `"idle"`, `"visible"`, or `"media"`
- `IslandInit<Props>` — the type of `init()`: it gets the element and the
  props, and returns a cleanup, `null`, or nothing
- `IslandModule<Props>` — a module with an `init` export
- `IslandModuleLike<Props>` — what `resolve` loads: an `IslandModule`, or a
  module whose default export is the `init` function
- `IslandRuntime` — what `createIslandRuntime()` returns: `scan`, `hydrate`,
  `dispose`, and `destroy`
- `IslandRuntimeOptions<Props>` — the options; a concrete `Props` makes
  `getProps` required

`Props` defaults to `unknown`.
