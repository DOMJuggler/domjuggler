# Islands

The `islands` entry point discovers static HTML markers and activates matching
modules later. It is host-agnostic: any static-site generator or server can emit
the required attributes.

In domjuggler, hydrating an island just means running its JavaScript: the
runtime loads the module and calls `init()`. Nothing is rendered again.

For island disposal and general lifecycle guidance, see
[Lifecycle and Cleanup](./lifecycle-and-cleanup.md).

## Public Surface

```js verify
import { createIslandRuntime } from "domjuggler/islands";
```

Public exports:

- `createIslandRuntime`
- `IslandActivationStrategy`
- `IslandInit`
- `IslandModule`
- `IslandModuleLike`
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
  <!-- Placeholder, visible before (and if) JavaScript runs. -->
  <p>Loading…</p>
</div>
```

Default attributes:

- `data-island`: module name
- `data-client`: activation strategy
- `data-props`: JSON props
- `data-media`: media query for `media` strategy

`data-island` is always required. If `data-client` is missing, the runtime uses
`load`; a `media` island additionally requires a non-empty `data-media` query.

## Runtime Bootstrap

```js verify
import { createIslandRuntime } from "domjuggler/islands";

const runtime = createIslandRuntime({
  idleTimeout: 2000,
  visibleRootMargin: "200px 0px",
  resolve: (name) => {
    // data-island is markup input — validate it before it becomes an import.
    if (!/^[a-z0-9-]+$/.test(name)) {
      throw new Error(`Invalid island name: ${name}`);
    }
    return import(`./islands/${name}.js`);
  },
});

const cleanup = runtime.scan(document);
```

`resolve(name, element)` loads the island module. It can use any module loading
strategy your host supports — but constrain the name first, or resolve through
an allowlist, because it comes from page markup (see
[Treat island names and props as untrusted](#treat-island-names-and-props-as-untrusted)).

### Resolver Specifiers

The specifier form decides whether a bundler can see your islands, so pick it
to match how the page is built:

- **With a bundler**, keep the static part of the import relative:
  `` import(`./islands/${name}.js`) ``. Vite expands that pattern at build time
  and emits one chunk per matching module, so every island is built and hashed
  with the rest of the app. Plain Rollup does not — it needs
  [`@rollup/plugin-dynamic-import-vars`](https://github.com/rollup/plugins/tree/master/packages/dynamic-import-vars),
  which is the same expansion Vite has built in. Without that plugin Rollup
  leaves the import as a runtime lookup and emits no island chunks, *silently* —
  no warning marks the missing output. On Vite the pattern matches file names,
  extension included, so islands written in TypeScript need
  `` import(`./islands/${name}.ts`) ``. With `.js`, Vite finds none of them, the
  build still succeeds, and every import fails at runtime with
  `Unknown variable dynamic import`.
- **A literal map of relative specifiers** (below) needs no plugin anywhere,
  because nothing about it is variable. It splits exactly the islands you list,
  and on Vite a literal `./islands/counter.js` also finds `counter.ts`. Prefer
  it if you are not on Vite.
- **On a static host with no build step**, use an absolute URL —
  `` import(`/islands/${name}.js`) `` — and serve those files yourself. See
  [Browser Without a Bundler](./browser-without-bundler.md).

Mixing the last form into a bundled app is the common first-run failure, and it
is specifically the *variable* absolute specifier that breaks: Vite refuses to
expand it, warning `Invalid import … imports must start with ./ in the static
part`, emits no island chunk, and the request 404s at runtime unless the host
serves that path anyway — for Vite, by placing the island files in `public/`.

A *literal* absolute specifier behaves differently: `import("/islands/counter.js")`
is resolved against the project root, so it bundles normally when the source
sits there and fails the build outright (`Module not found`) when it does not.
That makes it workable but brittle — it silently couples your resolver to the
project's root layout, which is why the
[allowlist](#treat-island-names-and-props-as-untrusted) below uses `./`.

`idleTimeout` is forwarded as the maximum wait for `requestIdleCallback`.
`visibleRootMargin` is forwarded to `IntersectionObserver`, so a positive
margin can start loading shortly before the element reaches the viewport.
These are runtime-wide defaults for their respective strategies; they do not
change `load` or `media` islands. On platforms without the relevant API, the
[fallback behavior](#exact-fallback-semantics) below still applies.

## Island Module

```js verify
import { signal } from "domjuggler/core";
import { mount, on, text } from "domjuggler/dom";

function readStart(props) {
  if (!props || typeof props !== "object") return 0;
  const start = props.start;
  return typeof start === "number" && Number.isFinite(start) ? start : 0;
}

// element is the island's own element, passed to init() by the runtime.
export function init(element, props) {
  const [count, setCount] = signal(readStart(props));

  return mount(element, () => {
    // mount() has cleared the placeholder.
    const button = document.createElement("button");
    const label = document.createElement("span"); // the count readout

    button.type = "button";
    button.append("Count: ", label);
    element.append(button);

    text(label, count); // (node, signal)
    on(button, "click", () => setCount((value) => value + 1));
  });
}
```

Register cleanup with `onCleanup()` inside the `mount()` or `enhance()` setup.
`init()` itself runs without an active owner, so an `onCleanup()` called
directly in it does nothing.

`init()` is synchronous and must return a cleanup function, `null`, or
`undefined`. Both nullish values mean that no cleanup is needed. Any
`PromiseLike` value, including a callable thenable, is a hydration failure; so
is any non-nullish value that is not a cleanup function. Failures are reported
through `onError` for scheduled hydration or rejected to a direct `hydrate()`
caller. Start async work inside `init()` and cancel it from the returned
cleanup. Valid cleanup functions are owned by the island runtime; returning one
from `mount()` or `enhance()` is the usual pattern. The runtime invokes each
cleanup without dependency tracking or an active owner. Calling a scan handle,
`dispose(element)`, or `destroy()` from inside reactive code therefore cannot
make teardown reads into dependencies or attach a nested `onCleanup()` to the
ambient effect.

Whether an island uses `mount()` or `enhance()` is the same SSR-boundary choice
covered in the DOM guide: a marker that already contains server-rendered content
can `enhance(element, …)` to keep that content; an empty marker uses
`mount(element, …)` to render client-only. See
[Choosing `enhance()` vs `mount()`: the SSR boundary](./dom.md#choosing-enhance-vs-mount-the-ssr-boundary).

## Accepted Module Shapes

The runtime accepts:

```js verify
export function init(element, props) {}
```

```js verify
export default function init(element, props) {}
```

A module that has both runs its named `init`, so TypeScript checks an `init`
next to a default export as an init function too.

For a host that remains placed, a resolved value without one of these `init`
shapes is a hydration failure: scheduled hydration reports it through `onError`,
and a direct `hydrate(element)` call rejects to its caller. If the host was
removed while the module was resolving, the generation is cancelled before the
shape is validated and nothing is reported — see
[Lifecycle Guarantees](#lifecycle-guarantees).

## Activation Strategies

Supported values:

- `load`: activate after a queued task once `scan()` has seen the
  island — near-immediate, not literally "on page load"
- `idle`: activate through `requestIdleCallback`, which enforces no deadline of
  its own; set `idleTimeout` to bound the wait
- `visible`: activate when `IntersectionObserver` reports visibility;
  `visibleRootMargin` can begin work before the element enters the viewport
- `media`: activate when the `data-media` query matches

A missing `data-client` attribute uses the `load` default. A present value is
matched exactly (no trimming or case folding): an empty or unrecognized value —
a typo such as `data-client="visble"` — is reported through `onError` and the
island stays **inactive** until the markup is corrected and a later `scan()`
picks it up. Lazy activation fails closed instead of silently loading eagerly.

### Exact fallback semantics

Deferred strategies degrade deliberately when a platform capability is missing.
The degraded behavior is a scheduled load — activation still happens, just
without the deferral:

- `idle` without `requestIdleCallback` becomes a one-millisecond timer:
  near-eager rather than meaningfully idle, and `idleTimeout` does not apply.
  At the time of writing that includes Safari, which does not ship
  `requestIdleCallback`
- `visible` without `IntersectionObserver` becomes a scheduled load

A `media` island without a non-empty query is a configuration error: it reports
through `onError` and stays inactive until corrected and scanned again.

Example media island:

```html
<div
  data-island="mobile-menu"
  data-client="media"
  data-media="(max-width: 768px)"
></div>
```

### `visible` islands need a host that renders a box

The `visible` strategy observes the island element itself with
`IntersectionObserver`, so that element must generate a layout box of its own.
A host styled **`display: contents`** generates none. It is never reported as
visible, so the island never activates and its module is never fetched — even
when its children are sized and on screen. Neither placeholder content nor a
`min-height` on the host changes that. Put `data-island` on an element that
renders, such as the wrapper's child, or give that island a different
activation strategy.

Size alone is not the requirement. An empty island element has zero height and
still activates when it scrolls into view, because `IntersectionObserver`
reports a target that touches the viewport even when the intersection has zero
area.

Placeholder content is still worth shipping:

```html
<!-- Activates and fetches its module only when scrolled into view. -->
<div data-island="chart" data-client="visible">
  <p>Loading chart…</p>
</div>
```

It is the right progressive-enhancement shape: the placeholder is visible
before (and if) JavaScript runs. `mount()` clears it when the island activates,
so it is replaced by the island's own DOM.

## Runtime Methods

### `scan(root?)`

Scans a root, schedules discovered islands, and returns cleanup for the
generations discovered by that call. Call it for the initial document and for
HTML inserted later.

```js
results.append(fragment);
const cleanupInserted = runtime.scan(results);
```

### `hydrate(element)`

Starts hydration for one element. The generation is recorded immediately, then
`getName` and `resolve` start on the next microtask. A same-element `hydrate()`
or `scan()` call made before resolution reuses that generation; calling
`dispose(element)`, `destroy()`, or its owning scan cleanup first cancels it
before resolver code starts.

Calling it on an element a `scan()` is still waiting to activate — one deferred
by `idle`, `visible`, or `media` — activates that pending generation early
rather than starting a competing one. The scan's cleanup handle keeps ownership
of the resulting island, and the scan's placement rule still applies, so a host
removed before the module resolves is cancelled as usual.

Hydrating an element whose island is already active is a no-op: it
neither reinitializes the island nor registers a second cleanup. If hydration
fails, the same element can be retried later.

```js
await runtime.hydrate(element);
```

### `dispose(element)`

Releases one element's island: cancels its scheduled activation, runs its
`init()` cleanup, and marks an in-flight request stale. This is an
element-scoped `destroy()`, not a cleanup handle — it releases whatever
generation that element currently has, whichever call started it — so it is the
only *targeted* release for an island the runtime's `selector` excludes.
`destroy()` reaches one too, but only by tearing down every other island with
it. Disposing an element with no current generation does nothing.

```js
runtime.dispose(element);
```

See [Cleanup](#cleanup) for how it interacts with a `scan()` handle covering the
same element.

### `destroy()`

Invalidates every generation the runtime tracks: cancels scheduled
activations, tears down active islands, and marks in-flight requests stale so
a module that resolves later cannot initialize. See
[Cleanup](#cleanup) for what an invalidated in-flight request still holds.

```js
runtime.destroy();
```

## Error Handling

Background hydration scheduled by `scan()` runs on its own — there is no caller
to catch a rejection — so failures are routed to an `onError` handler instead
of becoming unhandled rejections.

```js
const runtime = createIslandRuntime({
  resolve: (name) => {
    if (!/^[a-z0-9-]+$/.test(name)) {
      throw new Error(`Invalid island name: ${name}`);
    }
    return import(`./islands/${name}.js`);
  },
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

- a missing or empty island name
- a rejected `resolve()`
- a resolved module without a supported `init` export
- a thrown `init()`
- an `init()` return value other than a cleanup function, `null`, or
  `undefined`
- malformed default `data-props` JSON
- a throwing `getName`, `getProps`, `getStrategy`, or `getMediaQuery`
- an invalid value returned by a custom `getStrategy`
- a `media` strategy without a non-empty media query
- a cleanup that throws after `init()` reentrantly disposes its generation

Which failures reach it is decided by the generation's *origin*, not by the call
that happened to start hydration:

- a generation `hydrate(element)` started on its own is caller-owned. It rejects
  (or throws) to you and never reaches `onError`, so you handle it at the call
  site
- a generation `scan()` created still reports through `onError` when
  `hydrate(element)` activates it early or joins its pending hydration. The
  returned promise rejects as well, so the failure is observed in both places

Await the promise whenever you hydrate directly, so a caller-owned failure is
not an unhandled rejection:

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
  resolve: (name) => {
    if (!/^[a-z0-9-]+$/.test(name)) {
      throw new Error(`Invalid island name: ${name}`);
    }
    return import(`./widgets/${name}.js`);
  },
});
```

## Props

By default, props are parsed from `data-props` as JSON and typed as `unknown`.

```html
<div data-island="counter" data-props='{"start":3}'></div>
```

A missing attribute produces an empty object. Malformed JSON is a hydration
failure instead of silently changing the props: this includes an empty or
valueless `data-props` attribute, so omit the attribute or emit `{}` when there
are no props. Scheduled hydration reports invalid JSON through `onError`, while
direct `hydrate()` rejects. Every valid JSON value is accepted, including
`null`, arrays, strings, and numbers, so an island must validate the value
before reading fields. In TypeScript, choosing a concrete `Props` argument for
`createIslandRuntime<Props>()` requires a `getProps` validator/reader; without
one, `init` receives `unknown`. When a server writes a dynamic `data-props`
value, serialize it and HTML-escape it for the attribute's quote context; do not
interpolate raw JSON into markup.

## Treat Island Names and Props as Untrusted

`data-island` is page-markup input that `resolve` turns into a dynamic
`import()`: whoever controls the attribute chooses which module loads. Markup
your own server renders sits at the same trust level as the script tags it
renders — but the name should still never reach `import()` unconstrained. The
validated resolver shown throughout this guide is the floor:

```js
resolve: (name) => {
  if (!/^[a-z0-9-]+$/.test(name)) {
    throw new Error(`Invalid island name: ${name}`);
  }
  return import(`./islands/${name}.js`);
},
```

When you `scan()` HTML you did not author — fetched fragments, user-generated
content, third-party widgets — switch to an explicit allowlist, so no string
from the page ever becomes a module specifier:

```js
const islands = new Map([
  ["counter", () => import("./islands/counter.js")],
  ["lazy-panel", () => import("./islands/lazy-panel.js")],
]);

const runtime = createIslandRuntime({
  resolve: (name) => {
    const load = islands.get(name);

    if (!load) {
      throw new Error(`Unknown island: ${name}`); // never return undefined
    }

    return load();
  },
});
```

`resolve` must throw for unknown names rather than return `undefined`.
Returning `undefined` or any value without a supported `init` export is a
hydration failure: scheduled paths report it through `onError`, while direct
`hydrate(element)` calls reject.

On Vite, `import.meta.glob("./islands/*.js")` builds a lookup object for you,
with one chunk per island. Its keys are file paths such as
`"./islands/counter.js"`, not bare names, so look the name up as
`` modules[`./islands/${name}.js`] `` and throw when nothing matches. For
islands written in TypeScript, use `*.ts` and `.ts` keys: `*.js` matches no
`.ts` file and gives an empty object.

Two related rules:

- Sanitizing fetched HTML does not make its islands safe on its own:
  sanitizers keep `data-*` attributes, so an injected `data-island` survives
  DOMPurify. Strip `data-island`/`data-props` before calling `scan()` on HTML
  that should start no islands, such as user content. When the HTML is meant
  to start islands, the allowlist limits which modules load, but whoever can
  write into that HTML still chooses the host element and its props: allow
  only islands that are safe to start there.
- `data-props` is parsed with `JSON.parse` — it executes nothing, but it is
  still attacker-supplied data and may be any JSON value, not necessarily an
  object. Treat `props` as `unknown` and validate it in your island's `init()`.

## Cleanup

The runtime has three disposal entry points:

```js
const cleanupFragment = runtime.scan(fragment);
cleanupFragment();
```

```js
runtime.dispose(element);
```

```js
runtime.destroy();
```

They differ only in reach. A `scan()` cleanup acts on only the generations that
call discovered; `dispose(element)` acts on that one element's current
generation; `destroy()` acts on every current generation. All three invalidate
in-flight work, cancel schedules, and tear down active islands, but none can
abort a module request that is already running.

`hydrate(element)` returns a promise, not a cleanup handle. A successfully
active island created that way therefore has no handle of its own: its cleanup
runs through `dispose(element)`, through `destroy()`, or through a later
`scan()` cleanup that discovers the same generation.

The runtime is host-agnostic: it never registers with `enhance()`, `mount()`,
or `root()`. Islands scanned or hydrated inside one of them therefore keep
running after it is disposed unless you register their release there:

```js
mount(view, () => {
  // …append the route's markup, island hosts included…
  onCleanup(runtime.scan(view));
});
```

Returning the handle from an `enhance()` or `mount()` setup works too, since a
returned function becomes the setup cleanup; `root()` hands its callback's
return value back to you instead. For `hydrate(element)`, register
`onCleanup(() => runtime.dispose(element))`. Do not return its promise from a
setup: that is rejected as an async setup, and the hydration it started still
completes, unowned.

`dispose(element)` is the element-scoped release, and the only *targeted* one
that reaches an island the selector excludes. That matters for the
manual-island pattern — a selector such as `[data-island]:not([data-manual])`
opts elements out of scanning so the page can bring them up itself — because no
`scan()` will ever discover those elements, so no scan handle can ever tear them
down and `destroy()` could only do it by taking every other island with it:

```js
const runtime = createIslandRuntime({
  selector: "[data-island]:not([data-manual])",
  resolve,
});

// the opted-out host
const widget = document.querySelector('[data-island="chart"][data-manual]');

await runtime.hydrate(widget);

// Not runtime.scan(widget)() — that scan collects nothing, because `widget`
// does not match the selector, and its handle disposes nothing.
runtime.dispose(widget);
```

It is an element-scoped `destroy()` rather than a handle, so it is not
generation-scoped: it releases whatever generation the element currently has,
including one a `scan()` created. That scan handle then finds the generation
gone and no-ops for that element, exactly as it does after any other disposal.
Disposing an element with no current generation does nothing, and a disposed
element is released rather than blacklisted — hydrating or re-scanning it brings
it up again as a fresh generation.

Disposal matters because the runtime tracks its generations strongly, and what
it does is narrower than "frees everything". An in-flight module request is
invalidated rather than aborted. If it settles, the runtime removes its pending
bookkeeping. If it never settles — a `resolve()` implementation is free to
return a promise that does not — its captured state can stay reachable along
with the request. Invalidation still guarantees it cannot initialize, so what
remains is inert rather than a stale island.

Skipping disposal is another avoidable open-ended retention case. Scheduling
machinery can retain the host until activation or disposal, and an already
active generation holds its cleanup — either way for the runtime's lifetime,
whether or not the host is still in the document. No deferred strategy carries
a deadline of its own: a `visible` island that never scrolls into view, a
`media` island whose query never matches, and — because native
`requestIdleCallback` enforces no deadline without one — an `idle` island with
no `idleTimeout` on a page that never goes idle all simply wait, holding their
hosts. So in a long-lived app that swaps routes or re-renders lists, dispose the
generation first, then remove the DOM. An attempt that failed or was cancelled
before initializing reclaims its own tracking when it settles.

Island modules should return cleanup from `init()`. A cleanup returned by
`scan()` is generation-aware: after that generation is disposed and the same
element is hydrated again, calling the old handle is a no-op and cannot tear
down the replacement. The runtime invokes the `init()` cleanup in a neutral
reactive and owner context on both normal and reentrant-stale paths.

```js
export function init(element) {
  return enhance(element, () => {
    // bindings, listeners, effects
  });
}
```

For cancellable loading, start async work inside a synchronous owned
`enhance()` or `mount()` scope and register an `AbortController` there. The
runtime can then obtain and call cleanup immediately. Module `resolve()` stays
asynchronous; disposing a generation while it resolves prevents that stale
module from calling `init()`, and a replacement resolution can proceed without
waiting for it.

### Islands That Contain Islands

An island can sit inside another island's element:

```html
<div data-island="dashboard">
  <p>Loading dashboard…</p>
  <div data-island="clock"></div>
</div>
```

If the dashboard keeps that HTML with `enhance()`, both islands simply run. If
it uses `mount()`, which clears the element first, the clock's element is thrown
away, and what happens next depends on which module finished loading first:

- **Dashboard first:** `mount()` removes the clock before it starts. The runtime
  checks that an island is still on the page before starting it, so the clock
  never starts.
- **Clock first:** the clock is already running when `mount()` removes it. The
  runtime does not watch the page, so nothing stops it: it keeps ticking, its
  cleanup never runs, and the runtime keeps its removed elements in memory.
  With one `runtime.scan(document)` for the whole page, that lasts until the
  page closes.

Network timing decides which one you get, so a dashboard that uses `mount()`
stops the islands inside it first:

```js
// islands/dashboard.js
import { mount } from "domjuggler/dom";
import { runtime } from "../islands.js"; // the file that creates the runtime

export function init(dashboard) {
  // Stop the islands inside while they are still on the page.
  // Not runtime.dispose(dashboard): that would stop the dashboard itself.
  for (const island of dashboard.querySelectorAll("[data-island]")) {
    runtime.dispose(island);
  }

  return mount(dashboard, () => {
    // build the dashboard's own content
  });
}
```

`runtime.dispose()` also cancels an inner island that has not started yet, so
both orders now end the same way.

Simpler still, avoid the nesting: if the dashboard builds its own content, let
it build the clock as well, so there is one island to clean up instead of two.

## Sharing State Across Islands

Use a normal ESM module.

```js verify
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
- `dispose(element)` releases whichever generation that element currently has,
  including one a `scan()` created; disposing an element with no current
  generation does nothing
- a disposed element is released rather than blacklisted: hydrating or
  re-scanning it brings it up again as a fresh generation
- `null` and `undefined` init cleanups are accepted; other non-functions fail
  during hydration
- a failed direct `hydrate()` attempt can be retried later
- same-generation hydration requests deduplicate before resolver code starts
- cleanup handles cannot dispose a newer generation of the same element
- stale module resolutions cannot initialize a disposed generation and do not
  block a replacement resolution
- a generation started by `scan()` is placement-guarded. The host is checked
  before `getName()`, before `resolve()`, after a successful resolution, and
  immediately before `init()` — every point at which a user callback could have
  disconnected it. A parent island that takes over its contents with `mount()`,
  a swapped route, or a plain `remove()` therefore cannot leave a child
  initializing off-DOM. It says nothing about a child that is *already* active —
  see [Islands That Contain Islands](#islands-that-contain-islands)
- **cancellation is silent, failures are not.** Disconnection on an otherwise
  successful path reports nothing: a removed island is an ordinary lifecycle
  outcome. A failure a callback has already produced still reaches `onError`
  even when the host is gone — a rejected `resolve()`, or a throwing
  `getName()` / `getProps()` / `init()`. Only the runtime's own checks are
  skipped once the host is disconnected, so a host removed during an otherwise
  successful resolution is cancelled *before* module-shape validation and
  reports no unsupported-module error
- containment in the scanning root substitutes for being connected only when
  that root is an ordinary `DocumentFragment`. That keeps a scanned fragment
  hydratable before it is inserted, and it closes itself: inserting a fragment
  moves its children out, so it stops vouching for them. Containment alone could
  not be the test — a removed subtree still contains its descendants, so a route
  root that was connected when scanned and removed afterwards is held to the
  connected test instead. A `ShadowRoot` does not qualify either, because
  inserting a shadow host leaves its shadow children in place and the root would
  go on vouching for them. Scanning a detached plain element is not covered —
  insert it first, or call `hydrate()` on its islands directly
- when a direct `hydrate()` joins a generation `scan()` started, the generation's
  origin still decides background reporting: a rejection reaches `onError`, and
  every caller holding the shared promise observes the rejection as well
- an element moved elsewhere on the page still hydrates, because it stays
  connected
- a generation started by direct `hydrate(element)` skips placement checking:
  the caller named the element, so building it off-DOM and inserting it after
  hydration is supported. A `hydrate()` call that joins a generation already
  started by `scan()` inherits that generation's placement rule
- scheduled background failures are reported through `onError`, while direct
  `hydrate()` failures reject to the caller
- `load`, `idle`, `visible`, and `media` strategies have browser-driven coverage,
  including `visible` activation on scroll and `media` match/no-match behavior
