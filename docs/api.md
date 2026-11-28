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

Every JavaScript snippet below is a self-contained module type-checked against
the real public entry points by `npm run check:snippets`.

In those snippets, the **container** is the element you pass in as
the first argument to `enhance()` / `mount()` / `when()` / `each()` — named
`root` or `parent`, or for its markup like `panel` / `list` — and setup
callbacks keep using that name. **Child elements** such as `button` and
`label` are selected from it. `count`, `open`, `saving`, … are
**signals or values**, not DOM nodes. So in `text(label, count)` the first
argument is the node and the second is the value.

## Core

Import from `domjuggler/core`.

### `signal<T>(initial)`

Creates a getter/setter pair.

```js verify
import { signal } from "domjuggler/core";

const [count, setCount] = signal(0);
```

Behavior:

- getter reads current value
- setter accepts a value or updater function. A directly passed function is
  always called as the updater; to store a function value, return it from one,
  `setHandler(() => handler)`. The types reject a bare function that cannot
  also be an updater, as they do for `prop()`; non-function members such as
  `null` stay direct
- reads inside `memo()` or `effect()` track dependencies
- writes compare with `Object.is`
- same-value writes do not notify subscribers
- writes commit before dependent effects flush; if an effect throws, the setter
  propagates that error but the new value remains committed

### `memo<T>(fn)`

Creates a lazy cached computation.

```js verify
import { memo, signal } from "domjuggler/core";

const [count] = signal(0);
const doubled = memo(() => count() * 2);
```

Behavior:

- runs on first read
- caches the result
- tracks dependencies synchronously; reads after an `await` are not tracked
- recomputes when needed
- equal output avoids unnecessary downstream work
- once disposed it answers from its cache, so enclosing cleanups can still read
  derived values during teardown; its computation no longer runs and its
  subscriptions are removed. A memo disposed before its first computation has
  no cached value to return, so reading it throws

### `effect(fn)`

Runs immediately and reruns when tracked values change.

```js verify
import { effect, signal } from "domjuggler/core";

const [count] = signal(0);

const cleanup = effect(() => {
  console.log(count());
});
```

Behavior:

- returns cleanup
- reruns are queued and deduplicated
- pending effects run in creation order, so an effect runs before any effect
  its own runs created — which is how a region's controlling effect gets to
  dispose a branch before that branch's bindings run (see
  [Effect order](./core.md#effect-order))
- an effect queued again during a flush runs ahead of the younger effects still
  pending, so many effects writing a signal that an older effect reads rerun it
  once per write
- cleanups run before rerun and on disposal
- returned cleanup functions and `onCleanup()` registrations are both owned
- the callback must be synchronous; Promise-returning callbacks are rejected
- an error from the body or an upstream memo disposes the effect and its cleanup
- runaway updates are stopped by a work budget, not by detecting cycles: past
  1,000 runs in one flush, an effect runs again only while its run count times
  its depth — the length of the chain of effect runs that queued it — stays
  within 1,000,000. Otherwise it is disposed and the update throws
  `Reactive update depth exceeded.` A cycle that reruns the effect once per lap
  is stopped after 1,000 runs; a wide, shallow update passes; an update that is
  both deep and wide can be rejected although it would settle. Unrelated
  effects stay live for later writes (see
  [Effects that throw are disposed](./core.md#effects-that-throw-are-disposed))
- a rerun is abandoned rather than run again if the previous run's cleanup
  closed the effect's owner

### `batch(fn)`

Runs multiple writes and flushes after the outermost batch.

```js verify
import { batch, signal } from "domjuggler/core";

const [, setA] = signal(0);
const [, setB] = signal(0);

batch(() => {
  setA(1);
  setB(2);
});
```

The batch window ends when the callback returns; writes after an `await` are
not batched.

### `untrack(fn)`

Runs a function without dependency collection.

```js verify
import { signal, untrack } from "domjuggler/core";

const [count] = signal(0);
const value = untrack(() => count());
```

The no-tracking window ends when the callback returns.

### `root(fn)`

Creates an owner cleanup boundary.

```js verify
import { effect, root, signal } from "domjuggler/core";

const [count] = signal(0);

const cleanup = root((dispose) => {
  effect(() => count());
  return dispose;
});
```

`fn` receives `dispose`, and `root()` returns whatever `fn` returns, so return
`dispose` to keep a handle. Unlike an `enhance()` / `mount()` setup, a returned
function is not registered as cleanup; register teardown with `onCleanup()`. A
`root()` created inside another owner is also disposed with that owner.

The callback must be synchronous; Promise-returning callbacks are rejected.
Calling `dispose` closes the owner immediately; later owned work throws.

One narrow exception: if an `effect()` returns a cleanup but its owner closes
before that cleanup can be registered, the cleanup runs immediately instead of
throwing or being dropped. Explicit registration after disposal —
`onCleanup()`, a nested `root()`, a new effect or memo — still throws.

### `onCleanup(cleanup)`

Registers cleanup with the current owner.

```js verify
import { onCleanup, root } from "domjuggler/core";

const unsubscribe = () => {};

const cleanup = root((dispose) => {
  onCleanup(unsubscribe);
  return dispose;
});
```

If no owner exists, it does nothing. When a registered cleanup runs, dependency
tracking and owner context are both neutral, so teardown reads do not subscribe
ambient computations and nested `onCleanup()` calls are dropped.

### Core Types

- `Cleanup = () => void`
- `Accessor<T> = () => T`
- `Setter<T>` — a value or an updater; a function value is passed wrapped
- `MaybeAccessor<T> = T | Accessor<T>` — a function is always the accessor, so
  a function-valued `T` is passed as `() => fn`

## DOM

Import from `domjuggler/dom`.

For cleanup rules, read [Lifecycle and Cleanup](./lifecycle-and-cleanup.md).
For examples, read [DOM Guide](./dom.md) and [Recipes](./recipes.md).

### `enhance(root, setup)`

Creates a disposable scope for existing HTML.

```js verify
import { signal } from "domjuggler/core";
import { enhance, text } from "domjuggler/dom";

const root = document.createElement("main");
const label = document.createElement("span");
root.append(label);
const [count] = signal(0);

// root is the element you pass in (see naming above).
const cleanup = enhance(root, () => {
  text(label, count); // label is a child node, count is a value
});
```

Behavior:

- preserves existing children
- runs setup immediately, with `root` as its argument
- a returned function becomes setup cleanup; other synchronous return values
  are ignored
- setup must be synchronous; Promise-returning callbacks are rejected
- returns an idempotent cleanup
- owned bindings, effects, listeners, nested scopes, and cleanup registrations
  are disposed when cleanup is called or an enclosing owner disposes the scope
- setup-returned cleanup is scope-owned and runs at most once across explicit
  and enclosing-owner disposal
- both disposal paths use one order: owned children, then the setup cleanup,
  then registrations made during setup
- disposal continues if setup cleanup throws, and the first error wins — so a
  throwing child cleanup is what propagates, not the later setup cleanup

### `mount(root, setup)`

Creates a disposable scope for DOM the script owns.

```js verify
import { mount } from "domjuggler/dom";

const root = document.createElement("main");

const cleanup = mount(root, () => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Save";
  root.append(button);
});
```

Behavior:

- clears existing children before setup
- then behaves like `enhance()`, including its synchronous setup boundary
- cleanup stops owned work without clearing the container or restoring old DOM
- DOM appended directly by setup stays in place and inert; owned `when()` /
  `each()` regions remove their content and anchors on disposal
- does not restore old children if setup throws

### `text(node, value)`

Sets text content.

```js verify
import { signal } from "domjuggler/core";
import { text } from "domjuggler/dom";

const label = document.createElement("span");
const [status] = signal("Ready");

text(label, "Ready");
text(label, () => status());
```

Behavior:

- static values write once and return no-op cleanup
- accessor values update through an effect
- cleanup stops future updates
- the target node's children are replaced with text

### `attr(node, name, value)`

Sets or removes an attribute with `setAttribute()` / `removeAttribute()`. See
[when to use `attr()` or `prop()`](./dom.md#propnode-name-value).

```js verify
import { signal } from "domjuggler/core";
import { attr } from "domjuggler/dom";

const button = document.createElement("button");
const [open] = signal(false);
attr(button, "aria-expanded", () => (open() ? "true" : "false"));
```

Behavior:

- `false`, `null`, and `undefined` remove the attribute
- all other values are stringified and set
- accessor values update reactively

For ARIA states (`aria-hidden`, `aria-expanded`, `aria-checked`, …) the string
`"false"` is meaningful, so passing the boolean `false` removes the state rather
than setting it. Pass a string — e.g. `attr(button, "aria-expanded", () =>
String(open()))`.

### `prop(node, name, value)`

Assigns a property on the element object (`node[name] = value`). See
[when to use `attr()` or `prop()`](./dom.md#propnode-name-value).

```js verify
import { signal } from "domjuggler/core";
import { prop } from "domjuggler/dom";

const input = document.createElement("input");
const checkbox = document.createElement("input");
const [name] = signal("Ada");
const [checked] = signal(false);

prop(input, "value", name);
prop(checkbox, "checked", checked);
```

Use for live DOM state such as form control values and booleans.

A directly passed function is treated as a reactive accessor and invoked; to
assign a function value, use the accessor form `prop(node, "onSelect", () =>
handler)`. For function-typed properties the types reject a bare function that
cannot also be an accessor, as they do for signal setters; non-function members
such as `null` remain directly assignable.

### `classList(node, value)`

Patches controlled class names.

```js verify
import { signal } from "domjuggler/core";
import { classList } from "domjuggler/dom";

const panel = document.createElement("section");
const [open] = signal(false);
classList(panel, () => ({ "is-open": open() }));
```

Accepted values:

- string
- readonly string array
- object map of class names to booleans

Every shape splits on whitespace, so an object key may name several classes
(`{ "is-open is-visible": true }`). When two keys name the same class, the last
entry wins.

Behavior:

- string and array values are split on whitespace
- object-map truthy values add classes
- object-map falsy values remove classes
- unrelated existing classes are preserved
- controlled classes missing on later updates are removed

### `style(node, value)`

Patches controlled inline styles.

```js verify
import { signal } from "domjuggler/core";
import { style } from "domjuggler/dom";

const panel = document.createElement("section");
const [height] = signal(200);
style(panel, () => ({ "--height": `${height()}px`, opacity: 1 }));
```

Accepted values:

- object map of property names to string, number, null, or undefined

Behavior:

- `node` is any element with inline styles: HTML, SVG, or MathML. A bare
  `Element`, as `querySelector()` returns, has no `style` and needs narrowing
  first
- unrelated inline styles are preserved
- missing controlled properties are cleared on later updates
- custom properties and kebab-case names use `setProperty`
- numeric values are stringified as-is; units are not inferred, so length
  properties need strings such as `"14px"`
- camelCase names are assigned directly
- non-style CSSOM members such as `cssText` are ignored
- declaration priority is not represented; use a stylesheet or direct
  `CSSStyleDeclaration.setProperty()` when priority is required
- `null` and `undefined` clear a property

### `on(target, type, handler, options?)`

Adds an event listener.

```js verify
import { on } from "domjuggler/dom";

const button = document.createElement("button");
const cleanup = on(button, "click", () => {});
```

Behavior:

- returns listener cleanup
- registers cleanup with current owner when one exists
- every call registers its own listener, so a handler shared by several calls
  runs once per call and disposing one scope never removes another scope's
  listener; `removeEventListener()` with the original handler does not match
  it, so remove it through its cleanup
- a function handler is called with the current target as `this`, and an
  object's `handleEvent` is looked up when the event fires, as with
  `addEventListener()`
- native event names infer their DOM event type and listener `this` target in
  TypeScript; custom names fall back to `Event`
- cleanup is safe to call more than once

### `when(parent, condition, render, fallback?, options?)`

Anchored conditional region.

```js verify
import { signal } from "domjuggler/core";
import { when } from "domjuggler/dom";

const panel = document.createElement("section");
const [isOpen] = signal(false);

const renderOpen = () => document.createElement("p");
const renderClosed = () => document.createElement("p");

// panel = parent element the region is written into; isOpen = condition (signal).
const cleanup = when(panel, isOpen, renderOpen, renderClosed);
```

Behavior:

- inserts paired comment anchors into `parent`
- `parent` must be a stable container; an ordinary `DocumentFragment` throws,
  because inserting it would move the region out and leave the fragment empty
  (see [Region parents](#region-parents))
- renders `render` while `condition` is truthy, `fallback` while falsy
- `render`/`fallback` return a node, fragment, readonly node array, or nothing
- branch builders must be synchronous; Promise-returning builders are rejected
- branch builders run untracked; reactive data read directly while building a
  node is not tracked — connect it through `text()`, another binding, or an
  explicit `effect()`
- re-renders only when the boolean flips; the active branch runs in its own
  owner scope and is disposed on swap
- the controlling effect runs before the effects inside the branch, so a swap
  disposes the outgoing branch before its bindings can react to the state that
  removed it
- `options.before` inserts the region before an existing child of `parent`
- an initial render failure disposes its branch scope and removes both anchors
  before rethrowing
- a later branch-render failure is terminal for structural reconciliation: the
  failed scope is disposed and the controlling effect stops. Because the
  outgoing branch was already disposed, the region remains empty; dispose and
  recreate it before retrying
- any other error that escapes a later update is terminal in the same way. A
  throwing `condition` leaves the current branch in place; an outgoing branch
  cleanup that throws surfaces after the swap has completed. Either way the
  error propagates once and later writes are ignored without another error
  (see [Region failures](./dom.md#region-failures))
- calling the returned cleanup from a later condition, render, fallback, or
  outgoing branch cleanup stops the swap without a structural DOM error; the
  incoming scope is rolled back, the region stays disposed, and user cleanup
  errors still surface
- returns an idempotent cleanup that disposes the active branch and removes the
  anchors; an enclosing owner invokes that same teardown, and later calls are
  no-ops

### `each(parent, list, key, render, options?)`

Anchored keyed list region.

```js verify
import { signal } from "domjuggler/core";
import { each, text } from "domjuggler/dom";

const list = document.createElement("ul");
const [users] = signal([{ id: 1, name: "Ada" }]);

// list = parent element the rows are written into; users = the list (signal).
const cleanup = each(
  list,
  users,
  (user) => user.id,
  (user) => {
    const item = document.createElement("li");
    text(item, () => user().name);
    return item;
  },
);
```

Behavior:

- inserts paired comment anchors into `parent`
- `parent` must be a stable container; an ordinary `DocumentFragment` throws,
  because inserting it would move the region out and leave the fragment empty
  (see [Region parents](#region-parents))
- renders one scope per item; `render(item, index, key)` receives live item and
  index accessors plus the stable key, and returns a node, fragment, readonly
  node array, or nothing
- row builders must be synchronous; Promise-returning builders are rejected
- row builders run untracked; reactive data read directly while building a node
  is not tracked — connect it through `text()`, another binding, or an explicit
  `effect()`
- `key` must be unique within the list; a duplicate key throws before
  reconciliation changes the committed rows, and on a later update it is
  terminal like a row-render failure
- reconciles by `key`: persistent keys keep their DOM, new keys mount in list
  order, removed keys dispose their owner scope; same-key replacements update
  `item()` and reorders update `index()` without re-running render
- rows that keep their relative order are never moved; a reorder keeps the
  largest set of rows still in relative order in place and moves only the
  rest, and new rows are inserted straight into place
- the controlling effect runs before the rows' bindings: a removed row is
  disposed before its bindings can react to the change that removed it, and
  retained rows' bindings see the updated `item()` and `index()`
- markup already in `parent` is not discovered or hydrated; nodes returned by
  `render` become region-owned and are removed when their row is disposed (see
  [Server-rendered lists](./dom.md#server-rendered-lists))
- remove rows through the list; if external DOM code detaches a row node,
  `each()` reinserts it on the next list update
- `options.before` inserts the list before an existing child of `parent`
- an initial row-render failure rolls back every row and removes the anchors
- a later row-render failure is terminal for structural reconciliation: new
  rows are rolled back and the controlling effect stops, while the previously
  committed rows remain and their own bindings keep updating until disposal;
  dispose and recreate the region before retrying
- any other error that escapes a later update is terminal in the same way. A
  duplicate key or a throwing `list` or `key` callback leaves the committed
  rows as they were; an outgoing row cleanup that throws surfaces after the
  update has been applied. Either way the error propagates once, later writes
  are ignored without another error, and `item()` and `index()` stop updating
  (see [Region failures](./dom.md#region-failures))
- calling the returned cleanup from a later list, key, render, or outgoing row
  cleanup stops reconciliation without a structural DOM error; new rows are
  rolled back, the region stays disposed, and rollback cleanup errors still
  surface
- returns an idempotent cleanup that disposes every row and removes the anchors;
  an enclosing owner invokes that same teardown, and later calls are no-ops

### Region parents

`when()` and `each()` keep a reference to `parent` for as long as the region
lives, so `parent` has to stay the region's real container.

An ordinary `DocumentFragment` does not qualify. Inserting a fragment moves its
children out and leaves it empty, so the region's anchors end up in the
destination while the region still points at the fragment. Both operators
therefore reject a `DocumentFragment` parent with an error rather than letting a
region silently break on its first swap.

```js verify
import { signal } from "domjuggler/core";
import { when } from "domjuggler/dom";

const [open] = signal(false);
const renderDetail = () => document.createTextNode("Detail");

// ✗ throws: the region would be stranded when the fragment is inserted
const row = document.createDocumentFragment();

when(row, open, renderDetail);
```

Anchor to an element inside the fragment instead:

```js verify
import { signal } from "domjuggler/core";
import { when } from "domjuggler/dom";

const [open] = signal(false);
const renderDetail = () => document.createTextNode("Detail");
const host = document.body;

// ✓ the region's anchors live in `slot`, which travels with the fragment
const row = document.createDocumentFragment();
const slot = document.createElement("div");

row.append(slot);
when(slot, open, renderDetail);
host.append(row);
```

Or insert first and anchor to the live parent:

```js verify
import { signal } from "domjuggler/core";
import { when } from "domjuggler/dom";

const [open] = signal(false);
const renderDetail = () => document.createTextNode("Detail");
const host = document.body;

// ✓ `host` is a stable container, so it can own the region directly
const row = document.createDocumentFragment();

row.append(document.createElement("p"));
host.append(row);
when(host, open, renderDetail);
```

This restricts the region *parent* only. Returning a `DocumentFragment` **from**
a `render` or `fallback` callback is fully supported: its children are adopted
and tracked individually, and the emptied fragment is never referenced again.

A `ShadowRoot` is a valid parent — it never empties, because inserting the host
leaves the shadow children in place.

### DOM Types

- `DomSetup<T>` — a setup function declared on its own. `enhance()` and
  `mount()` pass it the container, so one function can set up many elements:
  `enhance(el, setupCounter)`.
- `DomContent`
- `DomContentResult` — `DomContent | void`, the return type of a `when()` or
  `each()` builder; the `void` lets a declared builder with no `return` compile
- `RegionOptions`
- `ClassListValue`
- `StyleValue`

## Islands

Import from `domjuggler/islands`.

### `createIslandRuntime(options)`

Creates a runtime for discovering, scheduling, hydrating, and disposing islands.

```js verify
import { createIslandRuntime } from "domjuggler/islands";

const runtime = createIslandRuntime({
  resolve: (name) => {
    // data-island is markup input — validate it before it becomes an import.
    if (!/^[a-z0-9-]+$/.test(name)) {
      throw new Error(`Invalid island name: ${name}`);
    }
    return import(`./islands/${name}.js`);
  },
});
```

`data-island` is markup input; validate the name (as above) or resolve through
an allowlist — see
[Treat island names and props as untrusted](./islands.md#treat-island-names-and-props-as-untrusted).
Keep the static part of the specifier relative so Vite can find and split the
island modules (plain Rollup needs `@rollup/plugin-dynamic-import-vars`, or an
explicit map instead); an absolute `/islands/…` path is the static-host form —
see [Resolver Specifiers](./islands.md#resolver-specifiers).

Runtime methods:

- `scan(root?)`
- `hydrate(element)`
- `dispose(element)`
- `destroy()`

Behavior:

- default selector is `[data-island]`
- default island name comes from `data-island`
- default props come from parsed `data-props` and are typed as `unknown`; a
  concrete `Props` type requires `getProps`
- default strategy comes from `data-client`, falling back to `load`
- supported strategies are `load`, `idle`, `visible`, and `media`
- `scan()` returns idempotent cleanup for the generations discovered by that
  call
- neither a `scan()` cleanup nor a `hydrate()` generation is registered with an
  enclosing owner scope; inside `enhance()`, `mount()`, or `root()`, register
  the release with `onCleanup()` (see
  [Who Owns Cleanup?](./lifecycle-and-cleanup.md#who-owns-cleanup))
- `destroy()` invalidates every generation that runtime tracks: schedules are
  cancelled and active islands torn down, while an in-flight request is
  invalidated rather than aborted
- `dispose(element)` does the same for one element. It is an element-scoped
  `destroy()`, not a handle: it releases whatever generation that element
  currently has, whichever call started it, so it disposes a `scan()` generation
  too and that scan handle no-ops for this element afterwards. Disposing an
  element with no current generation does nothing. It is the only *targeted*
  release for an island the selector excludes — one hydrated directly and never
  discovered by a scan; `destroy()` reaches such an island too, but only by
  tearing down every other island with it
- a disposed element is released, not blacklisted: `hydrate()` or a later
  `scan()` brings it up again as a fresh generation
- failed direct `hydrate()` calls can be retried
- `hydrate()` records the generation synchronously, then starts `getName` and
  `resolve` on the next microtask; same-element `hydrate()` or `scan()` calls
  made before resolution reuse that generation, while immediate generation
  cleanup can cancel before resolver code starts
- `hydrate()` on an element whose island is already active is a no-op: it
  neither reinitializes the island nor registers a second cleanup
- `init()` must return a cleanup function, `null`, or `undefined`; nullish
  values mean no cleanup, while Promises and other values fail hydration
- returned `init()` cleanup runs without dependency tracking or an active owner,
  including when a scan handle, `dispose(element)`, or `destroy()` is called
  from reactive code
- scan cleanup handles cannot dispose a newer island generation
- stale async module resolutions cannot initialize a disposed generation and
  do not block a replacement resolution
- a generation started by `scan()` is placement-guarded: the host is checked
  before `getName()`, before `resolve()`, after a successful resolution, and
  immediately before `init()`
- that guard covers hydration only. An island already active when its host
  leaves the DOM stays active — effects keep running and the runtime keeps
  holding it — until a covering `scan()` cleanup, `dispose(element)`, or
  `destroy()` runs, so a parent island that replaces its own contents must
  dispose the islands inside them first (see
  [Islands That Contain Islands](./islands.md#islands-that-contain-islands))
- cancellation is silent, but failures are not. A failure a callback has already
  produced still reaches `onError` even when the host is gone — a rejected
  `resolve()`, or a throwing `getName()` / `getProps()` / `init()`. Only the
  runtime's own checks are skipped once the host is disconnected, so a host
  removed during an otherwise successful resolution is cancelled *before*
  module-shape validation and reports no unsupported-module error
- containment in the scanning root substitutes for being connected only when
  that root is an ordinary `DocumentFragment` — a scanned fragment stays
  hydratable before it is inserted, while a route root that was connected when
  scanned and removed afterwards does not. A `ShadowRoot` does not qualify (it
  keeps containing its children after its host is removed), and neither does a
  detached plain element: insert it first, or `hydrate()` its islands directly
- when a direct `hydrate()` joins a generation `scan()` started, the generation's
  origin still decides background reporting — a rejection reaches `onError` —
  while every caller holding the shared promise observes the rejection too
- a generation started by direct `hydrate(element)` skips placement checking, so
  an element may be built off-DOM, hydrated, and inserted afterwards; a
  `hydrate()` call that joins a generation already started by `scan()` inherits
  that generation's placement rule
- a missing `data-client` defaults to `load`; an empty or unrecognized value is
  reported through `onError` and leaves the island inactive (fail closed)
- an invalid value returned by a custom `getStrategy` follows the same
  fail-closed path
- malformed default `data-props` (including an empty attribute) and `media`
  without a non-empty query follow the same scheduled `onError` path
- for a host that remains placed, a missing or empty island name is a hydration
  failure; scheduled paths report it through `onError`, while direct
  `hydrate(element)` calls reject
- a resolved module without a supported `init` export fails in the same way, and
  is likewise subject to the placement rule above

### Runtime Options

- `resolve(name, element)`
- `selector`
- `getName(element)`
- `getProps(element)`
- `getStrategy(element)`
- `getMediaQuery(element)`
- `idleTimeout` — maximum wait passed to `requestIdleCallback` for `idle`
  islands; it does not apply to the timer used where that API is missing (see
  [Exact fallback semantics](./islands.md#exact-fallback-semantics))
- `visibleRootMargin` — `IntersectionObserver` root margin for `visible`
  islands, useful for starting shortly before they enter the viewport
- `onError(error, element, name)` — reports scheduled background hydration
  failures, including missing names, malformed props/strategy configuration,
  unsupported module shapes, and invalid `init()` cleanup returns. It defaults
  to `console.error`. Reporting follows the generation's origin: a scan-owned
  generation reports here even when `hydrate()` activates it early or joins its
  pending hydration, and the caller's promise rejects as well. A generation
  `hydrate()` started on its own reports only through that promise.
  The handler must not throw — depending on the failure it may run synchronously
  during scheduling or from a promise continuation, and an exception from it is
  not caught.

### Island Module Shapes

The runtime accepts:

```js verify
export function init(element, props) {}
```

```js verify
export default function init(element, props) {}
```

For a host that remains placed, any other resolved value is an unsupported
module shape and causes hydration to fail visibly rather than leaving the island
silently inactive. A host removed while its module was resolving is cancelled
before the shape is validated, and reports nothing.

### Islands Types

- `IslandActivationStrategy`
- `IslandInit`
- `IslandModule`
- `IslandModuleLike`
- `IslandRuntime`
- `IslandRuntimeOptions`

Islands error and activation behavior:

- `onError` reporting for background hydration failures (scheduled paths only)
- `load`, `idle`, `visible`, and `media` activation strategies
