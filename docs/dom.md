# DOM Guide

The `dom` entry point contains helpers for attaching behavior to real DOM
nodes. It is enhancement-first: existing HTML stays in place unless you choose
`mount()`.

```js verify
import { signal } from "domjuggler/core";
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

## Naming Used In These Examples

The focused snippets name each argument by its role, not by a fixed identity —
the same element can be a container in one snippet and a selected child in
another:

- The **container** is the element you pass in as the first argument to
  `enhance()`, `mount()`, `when()`, or `each()`. It is `root` when handed to
  `enhance()` / `mount()` and `parent` for the element `when()` / `each()`
  write into. When a snippet selects it up front it is named for its markup,
  e.g. `form`, `panel`, `list`. Setup callbacks keep using that name. `setup`
  also receives the container as its argument; a snippet names that argument
  only when the container has no variable of its own, as in the event
  delegation example below.
- **Child elements** are nodes selected out of the container, such as
  `const button = root.querySelector("button")`. They are named for what they
  are: `button`, `label`, `input`, `toggle`.
- `count`, `open`, `saving`, `todos`, … are **signals or plain values**, never
  DOM nodes.

These focused snippets assume the selected nodes exist, so they skip the null
checks a real script should keep (the [Recipes](./recipes.md) show the guarded
form).

So in `text(label, count)`, `label` is the element written to and `count` is the
value written into it.

## `enhance(root, setup)`

Use `enhance()` for existing HTML.

```js
const app = document.querySelector("#app"); // the existing element you pass in
const save = () => console.log("saved");

const cleanup = enhance(app, () => {
  text(app.querySelector("[data-label]"), "Ready"); // node, then value
  on(app.querySelector("button"), "click", save); // node, event, handler
});
```

Behavior:

- creates an owner scope
- runs setup immediately and untracked: a signal read directly in setup never
  reruns an enclosing effect or memo
- preserves existing children
- accepts synchronous setup callbacks; a returned function becomes cleanup,
  while other synchronous return values are ignored
- rejects Promise-returning setup callbacks and disposes work created before the
  promise was returned
- the setup-returned cleanup belongs to the created scope, including when a
  nested scope is disposed through an enclosing owner
- if setup disposes its own scope, for example by disposing an enclosing one,
  the cleanup it returns runs right away
- returns an idempotent cleanup; every disposal path tears the scope down in
  the same order — owned children, then the setup cleanup, then registrations
  made during setup
- if a cleanup throws during disposal, the other cleanups still run, and the
  first error is thrown afterward

Inside setup, `text`, `attr`, `prop`, `classList`, `style`, `on`, `effect`, and
`onCleanup` are owned by the enhancement scope. An `enhance()` or `mount()`
created synchronously inside setup is owned as a child scope too.

## `mount(root, setup)`

Use `mount()` when JavaScript owns the container contents.

```js
const app = document.querySelector("#app"); // mount() clears it first
const save = () => console.log("saved");

const cleanup = mount(app, () => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Save";
  app.append(button);
  on(button, "click", save);
});
```

Behavior:

- clears existing children before setup
- then behaves like `enhance()`, including its synchronous, untracked setup
- cleanup stops owned work without clearing the container or restoring old DOM
- DOM appended directly by setup stays in place and inert; owned `when()` /
  `each()` regions remove their content and anchors on disposal
- if setup throws, cleared children are not restored

## Choosing `enhance()` vs `mount()`: the SSR boundary

domjuggler brings no server-side rendering of its own — the host (a static site
generator, a backend, or a template) produces the HTML. So the choice between
`enhance()` and `mount()` is really a choice about *where the markup for a region
comes from*, and it has consequences beyond the decision rule.

`enhance()` keeps the server-rendered content in the initial HTML:

- the content is in the page before any JavaScript runs — good for SEO, for
  readers without JavaScript, and for avoiding layout shift
- but it couples your setup to that markup's structure: if a template renames or
  restructures an element your setup queries, that drift surfaces only in your
  own selector code. The bindings themselves take a real node, so an unchecked
  `root.querySelector(...)` that no longer matches fails with an opaque
  `TypeError` from inside the binding, and a check that quietly returns leaves
  a dead widget with no error at all. Check the parts a widget requires and
  throw an error that names them, as the
  [Getting started](./getting-started.md#enhance-existing-html) counter does.
  domjuggler ships no dev-only warning for a missing target (a deliberate
  choice — no zero-cost mechanism reaches the no-bundler audience), so the
  markup contract is yours to keep, and that check is how you keep it

`mount()` renders the region from the client:

- it decouples the script from the server markup — the script owns the contents
- but that region has **no** server-rendered content: it is absent from the
  initial HTML and not reliably available to crawlers (some execute JavaScript,
  many do not), it is invisible without JavaScript, and it can cause layout
  shift as it fills in

The upside of this model, on both sides, is that domjuggler has no virtual-DOM
hydration-mismatch bug class: `enhance()` reads existing nodes and binds to them
rather than reconciling a fresh client render against the server tree, and
`mount()` starts from an empty container. There is no "server and client
rendered different trees" failure mode to debug.

Practical rule: use `enhance()` when the region's existing HTML is part of what
the user should see (and you accept coupling to that markup); use `mount()` when
the script renders the region's contents from scratch (and you accept that the
region is client-only). The same boundary applies inside islands — an island
marker that already contains server-rendered content can `enhance(el, …)`, while
an empty marker uses `mount(el, …)`. See [Islands](./islands.md) and
[Architecture](./architecture.md).

### Where `root()` fits

`enhance()` and `mount()` are built on `root()`, the core owner scope: each is a
`root()` tied to a container. To choose among the three, ask whose lifetime the
work follows:

- work that lives and dies with one element — its bindings, listeners, and
  timers — belongs in that element's `enhance()` or `mount()` and stops when
  that scope is disposed
- work that follows something else — a login session, a feature a click
  switches on — has no container to hand either helper, so it goes in a
  `root()`, which collects everything created inside behind one `dispose`

`root()` also handles its callback differently. It passes `dispose` in and
returns whatever the callback returns, so return `dispose` to keep a handle.
Unlike an `enhance()` or `mount()` setup, a function the callback returns is
not run as cleanup; register teardown with `onCleanup()`.
[Root Without DOM](./lifecycle-and-cleanup.md#root-without-dom) shows both
cases.

## `text(node, value)`

Sets `textContent`.

```js
const label = document.querySelector("#count"); // the element to write into
const [count, setCount] = signal(0);

// These update the text whenever count changes:
text(label, count); // the signal itself
text(label, () => `Count: ${count()}`); // a function that reads it

// These write the text once and never update it:
text(label, count()); // count() is only the value right now: 0
text(label, "Ready");
```

`count` and `() => count()` behave the same; write the arrow when you format or
combine values. Writing `count()` is the usual slip: it hands `text()` the
current value, so the text never updates.

Notes:

- static values are one-shot writes
- accessor values update reactively
- `null` and `undefined` write an empty string; other values go through
  `String()`
- the target node's children are replaced with text
- outside an owner scope, keep the returned cleanup

`text()` sets the node's text content, replacing **all** existing child nodes
with a single text node — except that assigning an empty string leaves no child
node at all. In an enhance-first page this means `text(el, …)` on an
element that contains child elements removes them. Target a dedicated text holder
(for example a `<span>`) when the surrounding markup must be preserved.

## `attr(node, name, value)`

Sets or removes an attribute: the `name="value"` text in the element's HTML,
written with `setAttribute()`. Use it for `aria-*`, `data-*`, and attributes
your CSS selects on.

```js
const button = document.querySelector("#menu-button");
const [open, setOpen] = signal(false);
const [saving, setSaving] = signal(false);

attr(button, "aria-expanded", () => (open() ? "true" : "false"));
attr(button, "disabled", saving);
```

Removal rules:

- `false`, `null`, and `undefined` remove the attribute
- everything else is converted to string and set
- `""` sets an empty attribute

That includes `true`, which is written as `"true"` on purpose. A boolean
attribute like `disabled` is on whatever its value is, and attributes that read
their value need the text: `aria-hidden=""` hides nothing, and `draggable=""`
does not make an element draggable.

`attr()` removes the attribute when the resolved value is `false`, `null`, or
`undefined`, which is what you want for boolean attributes like `disabled`. ARIA
states are different: `aria-hidden`, `aria-expanded`, `aria-checked`, and friends
treat the string `"false"` as a meaningful value, so passing the boolean `false`
removes the state instead of setting it. Pass a string for ARIA states:

```js
// button and open as in the example above.

// Removes aria-expanded when closed (usually not what you want):
attr(button, "aria-expanded", open);

// Sets aria-expanded="true" / "false":
attr(button, "aria-expanded", () => String(open()));
```

## `prop(node, name, value)`

Writes a property: a field on the element object, as in `input.value = "Ada"`.
Properties hold the element's live state, and they can be any type, not just
strings.

```js
const input = document.querySelector("#name");
const checkbox = document.querySelector("#notify");
const button = document.querySelector("#save");
const [name, setName] = signal("Ada");
const [enabled, setEnabled] = signal(true);
const [saving, setSaving] = signal(false);

prop(input, "value", name);
prop(checkbox, "checked", enabled);
prop(button, "disabled", saving);
```

Use `prop()` for live DOM state such as `value`, `checked`, `disabled`,
`indeterminate`, and selection properties.

An attribute and a property often share a name, but they are not the same
thing. On a form field, the `value` and `checked` attributes are only the
starting state. Once the user types or clicks, the field follows its
properties, and changing the attribute no longer changes what is on screen:

```js
// <input id="name" value="Ada">, and the user has typed "Grace":
const input = document.querySelector("#name");

attr(input, "value", "Linus"); // the field still shows "Grace"
prop(input, "value", "Linus"); // the field now shows "Linus"
```

Some names stay linked both ways, like `disabled`, so either helper works for
them. When in doubt, use `prop()` for state the user can change, and `attr()`
for ARIA, `data-*`, and attributes your CSS selects on.

### Function-valued properties

`prop()` calls any function you pass and assigns what it returns, the same rule
that makes `text(label, count)` work. So assigning a function itself, such as an
event-handler property or a custom element's callback, takes one extra arrow:

```js
const picker = document.querySelector("date-picker"); // a custom element
const handleSelect = (date) => console.log(date);

// Assigns handleSelect itself, without running it:
prop(picker, "onSelect", () => handleSelect);

// These run handleSelect right away and assign what it returns, undefined:
prop(picker, "onSelect", handleSelect); // a function is treated as an accessor
prop(picker, "onSelect", () => handleSelect()); // the same, written out
prop(picker, "onSelect", handleSelect()); // called once by you, never updated
```

The last three are the right forms when the function computes the value to
assign, as in `prop(input, "value", () => name().trim())`. They are only wrong
when the function is the value. To switch handlers later, read a signal inside
the arrow:
`prop(picker, "onSelect", () => (range() ? handleRange : handleSelect))`.

In TypeScript, a property typed as a function catches the mistake for handlers
that take arguments, like `handleSelect(date)`: the last three forms above fail
to compile. `null` stays assignable, so `prop(picker, "onSelect", null)` clears
the handler. A function that takes no arguments and returns something the
property accepts still compiles and runs as the accessor, so always wrap.
Signal setters follow the same rule; see
[`signal(initial)`](./core.md#signalinitial).

## `classList(node, value)`

Patches controlled class names while preserving unrelated classes.

```js
const panel = document.querySelector("#panel");
const [open, setOpen] = signal(false);
const [saving, setSaving] = signal(false);

classList(panel, "is-open"); // static: written once
classList(panel, ["is-open", "from-keyboard"]); // static too
classList(panel, () => ({
  "is-open": open(),
  "is-saving": saving(),
})); // updates whenever open or saving changes
```

Supported values:

- string: split by whitespace
- array of strings: each string is split by whitespace
- object map: each key is split by whitespace; truthy values add its classes,
  falsy values remove them

Because keys are split, `{ "is-open is-visible": open() }` controls both
classes. When two keys name the same class, the last entry wins.

Only classes controlled by this binding are removed on later updates. Classes
that were already on the element from SSR or third-party code are preserved.

## `style(node, value)`

Patches controlled inline style properties while preserving unrelated inline
styles.

```js
const panel = document.querySelector("#panel");
const [open, setOpen] = signal(false);
const [height, setHeight] = signal(120);

style(panel, () => ({
  color: "green",
  "font-size": "14px",
  "--panel-height": `${height()}px`,
  opacity: open() ? 1 : 0,
})); // updates whenever height or open changes
```

Supported values:

- object of property names to string, number, null, or undefined

Notes:

- works on any element with inline styles: HTML, SVG, and MathML
- custom properties and kebab-case names use `setProperty`
- camelCase names are assigned directly
- non-style CSSOM members such as `cssText` are ignored
- `null` and `undefined` clear a controlled property
- a controlled property left out of a later value is cleared
- numeric values are stringified as-is; units are not inferred, so use a string
  such as `"14px"` for a length property (unitless properties such as
  `opacity` may use numbers)
- numeric `0` is set as `"0"`, not cleared
- declaration priority is outside this helper's model; use a stylesheet or
  `node.style.setProperty(name, value, "important")` when priority is required

## `on(target, type, handler, options?)`

Adds an event listener and returns cleanup.

```js
const button = document.querySelector("#menu-button");
const form = document.querySelector("form");
const [open, setOpen] = signal(false);
const handleSubmit = (event) => event.preventDefault();

on(button, "click", () => setOpen((value) => !value));
on(form, "submit", handleSubmit, { capture: true });
```

Inside `enhance()`, `mount()`, or `root()`, cleanup is automatic. Outside a
scope, keep and call the returned cleanup.

Each call registers a listener of its own, even when calls pass the same
handler — two instances of one island module sharing a module-level handler,
say. The browser would otherwise merge them into one listener, which the first
scope to be disposed would remove for both. So a shared handler runs once per
call, and `removeEventListener()` with the original handler does not match an
`on()` listener: remove it through its cleanup or owner scope instead. The
`once` option and an aborted `signal` still remove it, as with
`addEventListener()`.

Also as with `addEventListener()`, a function handler gets the target as `this`,
and an object with a `handleEvent()` method can stand in for the function. The
method is looked up each time the event fires.

For many buttons, prefer event delegation:

```js
const runAction = (action) => console.log(action);

// The toolbar has no variable of its own, so setup names its argument.
enhance(document.querySelector("[data-toolbar]"), (toolbar) => {
  on(toolbar, "click", (event) => {
    // event.target is an EventTarget — narrow it before using Element APIs.
    const target = event.target;

    if (!(target instanceof Element)) {
      return;
    }

    const button = target.closest("button[data-action]"); // clicked <button>

    if (!(button instanceof HTMLElement) || !toolbar.contains(button)) {
      return;
    }

    const action = button.dataset.action;

    if (action) {
      runAction(action);
    }
  });
});
```

## `when(parent, condition, render, fallback?, options?)`

An anchored conditional region. `when()` inserts a pair of comment anchors into
`parent` and renders `render` while `condition` is truthy, or `fallback` (if
given) while it is falsy, swapping the DOM between the anchors as the boolean
flips.

`parent` must be a stable container — see [Region parents](#region-parents).

```js
const greeting = document.querySelector("#greeting"); // where it renders
const [loggedIn, setLoggedIn] = signal(false);

when(
  greeting,
  loggedIn,
  () => document.createTextNode("Welcome back!"), // while loggedIn is true
  () => document.createTextNode("Please log in."), // while it is false
); // shows "Please log in."

setLoggedIn(true); // swaps to "Welcome back!"
```

Behavior:

- `condition` may be a static boolean or a reactive accessor
- `render` and `fallback` return a `Node`, a `DocumentFragment`, a readonly
  array of nodes, or nothing
- branch builders run untracked; reactive data read directly while building a
  node is not tracked — connect it through `text()`, another binding, or an
  explicit `effect()`
- the active branch runs inside its own owner scope; swapping disposes the
  outgoing branch's effects, cleanups, and DOM before the next branch renders
- the region's controlling effect runs before the effects inside its branches,
  so a swap disposes the outgoing branch before any of its bindings can react to
  the state that removed it: `text(p, () => user().name)` inside
  `when(parent, () => user() !== null, …)` never runs against a `null` user. The
  condition must be computed from signals and memos — see
  [Effect order](./core.md#effect-order)
- it re-renders only when the boolean actually flips, so an upstream change that
  leaves the condition unchanged keeps the current branch and its state
- only the region between the anchors is touched; surrounding markup is left
  alone
- calling the returned cleanup from a later condition, render, fallback, or
  outgoing branch-cleanup callback, or from a custom element callback that
  inserting the incoming branch runs, stops that swap without a structural DOM
  error; an in-progress incoming scope is rolled back, the region remains
  disposed, and user cleanup errors still surface
- an error that escapes the region's controlling effect is terminal for the
  region: a render failure, a throwing `condition`, or an outgoing branch
  cleanup that throws — see [Region failures](#region-failures)
- returns a cleanup that disposes the active branch and removes the anchors

By default the region goes after `parent`'s existing children. Pass
`options.before` to put it in front of one of them instead:

```html
<p id="greeting"><a href="/help">Help</a></p>
```

```js
const greeting = document.querySelector("#greeting");
const [loggedIn, setLoggedIn] = signal(false);

when(
  greeting,
  loggedIn,
  () => document.createTextNode("Welcome back! "),
  () => document.createTextNode("Please log in. "),
  { before: greeting.querySelector("a") }, // render in front of the link
); // shows "Please log in. Help"
```

## `each(parent, list, key, render, options?)`

An anchored keyed list region. `each()` renders one scope per item of `list`
between comment anchors, then reconciles on every change: rows whose `key`
persists keep their DOM (moved when needed), new keys mount, and removed keys
dispose.

`parent` must be a stable container — see [Region parents](#region-parents).

```js
const list = document.querySelector("#todos"); // a <ul>
const [todos, setTodos] = signal([{ id: 1, label: "Buy milk" }]);

each(
  list, // parent element the rows are written into
  todos, // the list (signal)
  (todo) => todo.id, // key
  (todo) => {
    const li = document.createElement("li"); // row node returned to each()
    text(li, () => todo().label); // live item accessor
    return li;
  },
);
```

Behavior:

- `list` may be a static array or a reactive accessor. A reactive one must be
  set to a *new* array to notify — see
  [Objects and arrays need a new reference](./core.md#objects-and-arrays-need-a-new-reference)
- `key(item, index)` gives each item a stable identity; keys must be unique
  within the list, and a duplicate throws before reconciliation changes the DOM.
  On a later update that error also stops the list for good, so de-duplicate
  before you set
- `render(item, index, key)` receives live `Accessor<Item>` and
  `Accessor<number>` values plus the stable key; it returns a `Node`, a
  `DocumentFragment`, a readonly array of nodes, or nothing, and runs once per
  key in list order
- row builders run untracked; reactive data read directly while building a node
  is not tracked — connect it through `text()`, another binding, or an explicit
  `effect()`
- identity comes from `key`, so a row survives reorders rather than being
  re-rendered; same-key replacements update `item()`, and reorders update
  `index()`
- rows that keep their relative order are never moved, on any engine:
  insertions and removals move no retained row, and a reorder keeps the largest
  set of rows still in relative order where they are and moves the rest — the
  fewest moves the new order allows. New rows are inserted once, straight into
  place
- on browsers with `ParentNode.moveBefore()`, the rows that do move keep state
  such as focus, animations, media playback, and iframe state; the WebKit
  fallback preserves keyed DOM identity and order but cannot guarantee those
  stateful moves until the native API is available
- each row runs inside its own owner scope; removing an item disposes that
  scope's effects, cleanups, and DOM
- remove rows through the list; if external DOM code detaches a row node,
  `each()` reinserts it on the next list update
- the list's controlling effect runs before the rows' own bindings: a removed
  row is disposed before its bindings can react to the change that removed it,
  and retained rows' bindings run after `item()` and `index()` are updated
- markup already in `parent` is not discovered or hydrated; the nodes a row's
  render returns become region-owned and are removed with that row — see
  [Server-rendered lists](#server-rendered-lists)
- calling the returned cleanup from a later `list`, `key`, `render`, or outgoing
  row-cleanup callback, or from a custom element callback that inserting or
  moving a row runs, stops that reconciliation without a structural DOM error;
  any rows created by the interrupted attempt are rolled back, the region
  remains disposed, and user cleanup errors from that rollback still surface
- an error that escapes the region's controlling effect is terminal for the
  region: a render failure, a duplicate key, a throwing `list` or `key`
  callback, or an outgoing row cleanup that throws — see
  [Region failures](#region-failures)
- returns a cleanup that disposes every row and removes the anchors

`render` also receives the row's position and key: `render(item, index, key)`.
`index()` updates when rows move, and the key never changes. Like `when()`, the
list goes after `parent`'s existing children unless `options.before` names one
of them:

```html
<ul id="todos"><li class="add">+ Add a task</li></ul>
```

```js
const list = document.querySelector("#todos");
const [todos, setTodos] = signal([
  { id: 1, label: "Buy milk" },
  { id: 2, label: "Walk the dog" },
]);

each(
  list,
  todos,
  (todo) => todo.id,
  (todo, index, id) => {
    const li = document.createElement("li");
    li.dataset.id = String(id); // the key: fixed for the row's lifetime
    text(li, () => `${index() + 1}. ${todo().label}`); // index() follows moves
    return li;
  },
  { before: list.querySelector(".add") }, // keep "+ Add a task" last
); // 1. Buy milk / 2. Walk the dog / + Add a task
```

## Region parents

A region holds on to its `parent` for as long as it lives, so `parent` has to
stay the container that actually holds the anchors.

An ordinary `DocumentFragment` does not qualify: inserting a fragment moves its
children out and leaves it empty, so the anchors end up in the destination while
the region still points at the fragment. `when()` and `each()` therefore reject
a `DocumentFragment` parent with an error, instead of letting the region break
on its first swap.

```js
const [open, setOpen] = signal(false);
const renderDetail = () => document.createTextNode("Details");

// ✗ throws: the region would be stranded once the fragment is inserted
const fragment = document.createDocumentFragment();
when(fragment, open, renderDetail);

// ✓ anchor to an element inside the fragment — it travels with the row
const row = document.createDocumentFragment();
const slot = document.createElement("div");
row.append(slot);
when(slot, open, renderDetail);
```

Or insert the fragment first, and anchor the region to the element it went
into.

This constrains the region *parent* only. Returning a `DocumentFragment` **from**
a `render` or `fallback` callback stays fully supported: its children are adopted
and tracked individually, so building a row in a fragment and handing it to
`each()` works as before. A `ShadowRoot` is also a valid parent, because it never
empties.

## Server-rendered lists

`when()` and `each()` do not automatically discover or hydrate existing markup.
Their anchors go after the parent's existing children (or before
`options.before`), and they render only what their callbacks return. Nodes
returned by a render callback become region-owned — moved between the anchors
and removed when that branch or row is disposed — whether the callback built
them or found them in the page. So `each()` over a `<ul>` that already holds
server rows, with a render that builds new nodes, adds a second copy of every
row after them.

Give each list one owner:

- **The server owns the rows.** Keep them as plain HTML and `enhance()` them in
  place: one delegated listener on the list (see
  [`on()`](#ontarget-type-handler-options)) plus per-row bindings where a row
  needs live state. Rows inserted later need the same enhancement.
- **The client owns the rows.** Render the list with `each()`, and have the
  server send it empty, or with placeholder content that `mount()` clears. Seed
  the data from markup rendered for that purpose — a `data-*` attribute, or JSON
  in a `<script type="application/json">` element — not by reading it back out
  of rows you are about to replace.

## Region failures

A region stops for good when an error escapes its controlling effect. A render
callback that throws is the obvious case, and it is not the only one: a
duplicate `each()` key, a `condition`, `list`, or `key` callback that
throws, and an outgoing branch or row cleanup that throws all end the region
the same way.

The error propagates once, from the write that triggered the update. After that
the region no longer reacts: later writes are ignored **without another error**,
and the rows of an `each()` stop receiving `item()` and `index()` updates.
Dispose the region and create it again to recover. The cure is a callback that
cannot throw, and for a list, keys de-duplicated before the write.

What the failed update leaves in the DOM depends on where it failed:

- while the region is being created, the partially created scope and the
  anchors are removed before the error is rethrown, because no cleanup handle
  can be returned
- a `when()` branch that fails to render leaves the region empty: the outgoing
  branch is disposed before the incoming one renders
- an `each()` row that fails to render is rolled back along with the other rows
  of that attempt, and the previously committed rows remain, because row
  removal waits until every new row has rendered
- a duplicate key, or a throwing `condition`, `list`, or `key` callback, fails
  before anything changes, so the current branch or rows stay as they were
- a throwing outgoing cleanup surfaces after the update has completed, so the
  new branch or the updated rows are in place

Whatever remains keeps its own bindings and is still owned by the region: its
cleanup, or the enclosing scope, removes it.

## Static Values vs Accessors

All DOM write helpers use this rule:

- static value: write once, return no-op cleanup
- accessor value: create an effect, update when dependencies change, return
  effect cleanup
- an accessor or write that throws on an update: the error surfaces from the
  write that triggered it, the element keeps its last value (a write that
  throws partway keeps what it changed), and the binding runs again on the next
  change; a throw on the first run makes the helper throw instead

```js
const label = document.querySelector("#status");
const [status, setStatus] = signal("Ready");

text(label, "Ready"); // one-shot
text(label, status()); // one-shot too: status() is the current value
text(label, status); // reactive: the signal itself is an accessor
text(label, () => `Status: ${status()}`); // reactive: an arrow builds the text
```

Read next:

- [Lifecycle and Cleanup](./lifecycle-and-cleanup.md)
- [Recipes](./recipes.md)
