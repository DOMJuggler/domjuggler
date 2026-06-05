# domjuggler Technical Deep Dive

This is the long source-tree walkthrough for maintainers. New users should
start with [Docs Home](./README.md) and [Getting Started](./getting-started.md).

This guide is for engineers who want to understand how `domjuggler` is
structured today, how the pieces fit together, and how it can be used across
progressive-enhancement, islands, and single-page-app workflows.

Important context up front:

- the package scaffold, checks, and docs are in place
- the core reactive graph and owner tree now have an initial real implementation
- the cleanup scope and islands runtime already have useful behavior
- the simple DOM write helpers now react to accessor values and return cleanup functions
- `mount()` now owns and clears its container before setup
- `when()` and `each()` are anchored DOM region operators with owner-scoped disposal

Read this as a "how the system is built and where it is going" walkthrough,
not as the first consumer API tutorial.
For practical cleanup rules and memory-leak prevention examples, read
[Lifecycle and Cleanup](./lifecycle-and-cleanup.md).

## 1. The Mental Model

`domjuggler` is split into three public layers:

- `core`: fine-grained reactive primitives
- `dom`: DOM-first enhancement helpers
- `islands`: host-agnostic client bootstrapping for interactive regions

The package is intentionally browser-first and ESM-only.

The key design rule is:

- `core` should know nothing about the DOM
- `dom` should know nothing about site generators
- `islands` should know how to discover and hydrate browser islands, but not how a specific host generated the HTML

The root public entry point in [src/index.ts](../src/index.ts) simply curates exports from those three layers. It does not add extra runtime logic.

## 2. How the Package Is Built

### Public entry points

The package exports are defined manually in [package.json](../package.json):

- `domjuggler`
- `domjuggler/core`
- `domjuggler/dom`
- `domjuggler/islands`

Those map to these source entry files:

- [src/index.ts](../src/index.ts)
- [src/core/index.ts](../src/core/index.ts)
- [src/dom/index.ts](../src/dom/index.ts)
- [src/islands/index.ts](../src/islands/index.ts)

This is an important part of the package shape. The public API is curated on
purpose, and internal helpers such as island scanning and prop parsing are kept
private.

### Build pipeline

The library build is configured in [tsdown.config.ts](../tsdown.config.ts).

What it currently does:

- builds multiple ESM entry points
- targets browsers, not Node
- outputs to `dist/`
- emits declaration files and sourcemaps

The result is a small package shape that works well across the spectrum: progressively-enhanced pages, islands, multi-entry browser projects, and JavaScript-owned single-page apps.

### Validation and tests

Validation is spread across a few places:

- [vitest.config.ts](../vitest.config.ts) defines separate `unit` and `browser` projects
- [tests/unit/exports.test.ts](../tests/unit/exports.test.ts) validates the public surface and cleanup scope basics
- [tests/unit/core-reactivity.test.ts](../tests/unit/core-reactivity.test.ts) validates initial core graph behavior
- [tests/browser/smoke.browser.test.ts](../tests/browser/smoke.browser.test.ts) validates browser DOM access and parts of the islands lifecycle
- [tests/browser/islands.browser.test.ts](../tests/browser/islands.browser.test.ts) validates the islands `onError` policy, all four activation strategies, and retry/disposal robustness
- [package.json](../package.json) wires `publint` and `attw` into the release checks

This means the package shape, core runtime, DOM bindings (including anchored
`when()` and keyed `each()`), and islands runtime are now meaningful and
complete. The islands `onError` hook now routes scheduled background failures,
the Milestone 4 examples are runnable under `examples/`, and the Milestone 5
hardening pass is in place (size report, publish-contents gate, leak-focused
tests, an opt-in cross-browser matrix, and a benchmark harness; dev guards
deferred for v1), so the remaining work is the Milestone 6 release documentation
polish rather than core runtime gaps.

## 3. Source Tree Walkthrough

### Root module

Relevant files:

- [src/index.ts](../src/index.ts)

Responsibility:

- re-export the public API
- keep the package surface small and intentional

There is no hidden runtime in the root module. It is only a curated facade.

### Core layer

Relevant files:

- [src/core/index.ts](../src/core/index.ts)
- [src/core/types.ts](../src/core/types.ts)
- [src/core/signal.ts](../src/core/signal.ts)
- [src/core/memo.ts](../src/core/memo.ts)
- [src/core/effect.ts](../src/core/effect.ts)
- [src/core/batch.ts](../src/core/batch.ts)
- [src/core/root.ts](../src/core/root.ts)
- [src/core/cleanup.ts](../src/core/cleanup.ts)
- [src/core/untrack.ts](../src/core/untrack.ts)
- [src/internal/graph.ts](../src/internal/graph.ts)
- [src/internal/owner.ts](../src/internal/owner.ts)

#### `types.ts`

[src/core/types.ts](../src/core/types.ts) defines the shared vocabulary used everywhere else:

- `Cleanup`
- `MaybeCleanup`
- `Accessor<T>`
- `Setter<T>`
- `MaybeAccessor<T>`

These types are foundational because both the reactive layer and the DOM layer use them.

#### Cleanup and scope management

[src/core/cleanup.ts](../src/core/cleanup.ts) registers cleanup callbacks with the current owner.

It provides:

- `onCleanup(cleanup)`
- `runCleanups(cleanups)`

How it works today:

- `onCleanup()` appends into the active owner cleanup list
- `runCleanups()` drains an explicit cleanup array in reverse order
- effect reruns reset owned children and per-run cleanups before executing again

This gives the project owner-linked LIFO cleanup behavior.

#### `root()`

[src/core/root.ts](../src/core/root.ts) creates an owner boundary and gives you a `dispose()` function for the created scope.

Current behavior:

- it creates an owner boundary
- it lets nested code register cleanups via `onCleanup()`
- it owns nested effects and memos created inside the root
- calling the returned dispose function tears down child owners and cleanups

#### `signal()`

[src/core/signal.ts](../src/core/signal.ts) creates a tracked source node and returns:

- a getter
- a setter

What works today:

- reading the current value
- writing a raw value
- writing with an updater function
- dependency tracking
- `Object.is` equality no-op behavior
- subscriber notification
- graph propagation

#### `memo()`

[src/core/memo.ts](../src/core/memo.ts) creates a lazy cached computation.

Today it:

- tracks upstream sources when read
- caches its value
- becomes dirty or `check` when upstream sources change
- recomputes lazily on demand
- uses `Object.is` to avoid waking downstream subscribers when output is unchanged

#### `effect()`

[src/core/effect.ts](../src/core/effect.ts) creates an eager computation.

What works today:

- `fn` runs once immediately
- `onCleanup()` calls inside the effect are captured
- if `fn` returns a cleanup function, that cleanup is captured too
- the effect reruns when tracked signals or memos change
- the runtime unsubscribes and resubscribes on each rerun
- queued reruns are deduplicated and flushed synchronously outside batches
- the returned dispose function unsubscribes the effect and runs owned cleanups

#### `batch()` and `untrack()`

- [src/core/batch.ts](../src/core/batch.ts)
- [src/core/untrack.ts](../src/core/untrack.ts)

Implemented behavior:

- `batch()` coalesces downstream effect work and flushes synchronously on outermost exit
- `untrack()` suppresses dependency collection without changing owner context

#### Graph and owner internals

- [src/internal/graph.ts](../src/internal/graph.ts)
- [src/internal/owner.ts](../src/internal/owner.ts)

These are now the initial Milestone 1 runtime foundation:

- `SignalNode`, `MemoNode`, and `EffectNode`
- `clean`, `check`, `dirty`, `running`, and `disposed` states
- synchronous flush queue with effect deduplication
- nested owner tree disposal

This core is intentionally small, but it is no longer placeholder-only.

### DOM layer

Relevant files:

- [src/dom/index.ts](../src/dom/index.ts)
- [src/dom/enhance.ts](../src/dom/enhance.ts)
- [src/dom/mount.ts](../src/dom/mount.ts)
- [src/dom/text.ts](../src/dom/text.ts)
- [src/dom/attr.ts](../src/dom/attr.ts)
- [src/dom/prop.ts](../src/dom/prop.ts)
- [src/dom/class-list.ts](../src/dom/class-list.ts)
- [src/dom/style.ts](../src/dom/style.ts)
- [src/dom/on.ts](../src/dom/on.ts)
- [src/dom/when.ts](../src/dom/when.ts)
- [src/dom/each.ts](../src/dom/each.ts)
- [src/dom/region.ts](../src/dom/region.ts)
- [src/internal/utils.ts](../src/internal/utils.ts)

#### `enhance()`

[src/dom/enhance.ts](../src/dom/enhance.ts) is the most useful DOM helper right now.

It:

- creates a reactive root scope using `root()`
- runs a setup function against an existing DOM subtree
- returns a combined cleanup that first runs the setup cleanup, then disposes the root scope

This is the key progressive-enhancement primitive in the current scaffold.

#### `mount()`

[src/dom/mount.ts](../src/dom/mount.ts) is the "client owns this container" version of `enhance()`.

It clears existing container children before setup runs, then creates the same disposable root scope used by `enhance()`.

#### Reactive DOM write helpers

These all accept static values or `MaybeAccessor` values:

- [src/dom/text.ts](../src/dom/text.ts)
- [src/dom/attr.ts](../src/dom/attr.ts)
- [src/dom/prop.ts](../src/dom/prop.ts)
- [src/dom/class-list.ts](../src/dom/class-list.ts)
- [src/dom/style.ts](../src/dom/style.ts)

Today:

- `text()` writes `textContent`, replaces the target node's children with text, and updates when an accessor changes
- `attr()` sets or removes an attribute and updates when an accessor changes
- `prop()` writes a DOM property and updates when an accessor changes
- `classList()` patches controlled class names from string, array, or object-map values without removing unrelated classes
- `style()` patches controlled declarations from a CSS string or property object without removing unrelated inline styles
- static values remain one-shot writes, avoid effect allocation, and return a no-op cleanup

Accessor values are bound through effects. Inside `enhance()` or `root()` those effects are scope-owned automatically; outside a scope, keep and call the returned cleanup.

#### `on()`

[src/dom/on.ts](../src/dom/on.ts) is fully useful already.

It:

- adds an event listener
- returns a cleanup function that removes it
- registers that cleanup with the current owner scope when called inside `enhance()` or `root()`

This pairs naturally with `enhance()` and the current cleanup scope behavior.

#### `when()` and `each()`

- [src/dom/when.ts](../src/dom/when.ts)
- [src/dom/each.ts](../src/dom/each.ts)
- [src/dom/region.ts](../src/dom/region.ts) (shared anchored-region helpers)

Both are anchored DOM region operators that take an explicit `parent`, insert a
pair of comment anchors, and return a region cleanup:

- `when(parent, condition, render, fallback?, options?)` runs a controlling
  effect that tracks `condition`. It re-renders only when the boolean flips, and
  the active branch lives in its own owner scope that is disposed on swap.
- `each(parent, list, key, render, options?)` renders one owner scope per item
  and reconciles with start/end synchronisation plus a keyed map for the middle
  (no longest-increasing-subsequence pass): persistent keys keep their DOM
  (moved as needed), new keys mount in list order, and removed keys dispose.
- Branch and row scopes are parented to the owner captured when the operator
  runs — not to the controlling effect — so they survive effect reruns and are
  torn down when the surrounding scope disposes. `region.ts` builds them with
  `getOwner()` + `runWithOwner()` + `root()`, registers node removal as an owner
  cleanup, and untracks the render so it never subscribes the controlling effect.

### Islands layer

Relevant files:

- [src/islands/index.ts](../src/islands/index.ts)
- [src/islands/types.ts](../src/islands/types.ts)
- [src/islands/runtime.ts](../src/islands/runtime.ts)
- [src/islands/scan.ts](../src/islands/scan.ts)
- [src/islands/props.ts](../src/islands/props.ts)
- [src/islands/strategies.ts](../src/islands/strategies.ts)
- [src/internal/scheduler.ts](../src/internal/scheduler.ts)

#### Public surface

[src/islands/index.ts](../src/islands/index.ts) intentionally exposes only:

- `createIslandRuntime`
- public islands types

That keeps the host contract simple and prevents leaking internal runtime details into the consumer API.

#### Island types

[src/islands/types.ts](../src/islands/types.ts) defines:

- activation strategies: `load`, `idle`, `visible`, `media`
- `IslandInit`
- flexible accepted module shapes
- runtime options
- runtime public methods

Important detail:

- the current runtime already accepts `init` exports, default function exports, and default objects with `init`

That makes island modules flexible without making the runtime host-specific.

#### `createIslandRuntime()`

[src/islands/runtime.ts](../src/islands/runtime.ts) is the heart of the islands layer.

Internally it keeps several maps and sets:

- `hydrated`: elements that completed initialization
- `active`: cleanup functions for hydrated islands
- `pending`: in-flight hydration promises
- `scheduled`: cancellation functions for deferred activations
- `tokens`: monotonic guards to ignore stale async work

Key internal functions:

- `normalizeIslandInit()`: accepts multiple module shapes
- `disposeElement()`: cancels scheduling, runs cleanup, clears bookkeeping
- `hydrate()`: loads a module, runs `init()`, stores cleanup, guards against stale async results
- `schedule()`: chooses the right activation strategy
- `scan()`: finds island elements and schedules each one
- `start()`: alias for `scan()`
- `destroy()`: disposes all tracked islands

This means the islands layer is the most behaviorally complete part of the current runtime.

#### Scanning and prop parsing

- [src/islands/scan.ts](../src/islands/scan.ts)
- [src/islands/props.ts](../src/islands/props.ts)

`collectIslands()`:

- checks the root itself
- checks matching descendants
- deduplicates with a `Set`

`parseJsonAttribute()`:

- reads a JSON attribute
- returns a fallback if missing
- returns a fallback if parsing fails

That makes the runtime forgiving around malformed or missing `data-props`.

#### Activation strategies

[src/islands/strategies.ts](../src/islands/strategies.ts) contains the deferred hydration policy:

- `load`: microtask scheduling through [src/internal/scheduler.ts](../src/internal/scheduler.ts)
- `idle`: `requestIdleCallback` with a `setTimeout()` fallback
- `visible`: `IntersectionObserver`
- `media`: `matchMedia`

This file is a good example of the package style:

- keep the public API small
- keep host behavior declarative through attributes and options
- hide platform-specific branching inside internal helpers

## 4. What Already Works vs What Is Planned

### Already useful today

These parts already provide real value:

- public package shape and exports
- build and package validation setup
- `signal()`, `memo()`, `effect()`, `batch()`, and `untrack()` backed by the core graph
- `onCleanup()` and `runCleanups()`
- `root()` as an owner-linked disposable cleanup boundary
- `enhance()` as a disposable setup scope
- `on()` returning listener cleanup and registering it with the current owner scope when present
- reactive `text()`, `attr()`, `prop()`, `classList()`, and `style()` bindings for accessor values
- direct cleanup returns from DOM write helpers
- anchored `when()` conditional regions and keyed `each()` list regions, with owner-scoped disposal
- islands scanning, scheduling, hydration guards, explicit disposal, and retry-after-failure

### Still scaffolded

These parts exist but are not yet the final deliverable:

- Milestone 6 release documentation polish (the `enhance`-vs-`mount` SSR/SEO/no-JS trade and a final pre-publish docs review) has not started; the Milestone 5 hardening pass is in place (leak-focused tests, a benchmark harness, a size report, a publish-contents gate, and an opt-in cross-browser matrix), with development-only DX guards deferred for v1

The `examples/` directory now holds seven runnable examples (Milestone 4) — each
with a real `index.html` plus entry modules, served by `npm run examples:dev`.

This split matters a lot when you try to build production behavior on top of the current code.

## 5. Usage Cases and How They Map to the API

The easiest way to understand `domjuggler` is to look at concrete usage patterns.

### Case 1: Enhance existing HTML with event listeners

Best fit:

- server-rendered pages
- static-site HTML
- simple UI behaviors like menus, toggles, tabs, counters, or overlays

Recommended API:

- `enhance()`
- `on()`
- `text()`, `attr()`, `prop()`, `classList()`, `style()`

What works today:

```ts
import { enhance, on, text } from 'domjuggler';

const root = document.querySelector<HTMLElement>('[data-counter]');

if (root) {
  const cleanup = enhance(root, (scope) => {
    const label = scope.querySelector<HTMLElement>('[data-label]');
    const button = scope.querySelector<HTMLButtonElement>('[data-button]');

    if (!label || !button) {
      return;
    }

    let count = 0;
    text(label, count);

    on(button, 'click', () => {
      count += 1;
      text(label, count);
    });
  });

  // later: cleanup();
}
```

Why this works now:

- no reactive graph needed
- `enhance()` gives you disposal
- `on()` handles event listener cleanup through the enhancement scope
- `text()` is enough for manual updates

### Case 2: Bind DOM properties instead of attributes

Best fit:

- form controls
- `checked`, `value`, `indeterminate`, `disabled`, etc.

Recommended API:

- `prop()`
- `attr()` when you really mean attributes

Example:

```ts
import { prop, attr } from 'domjuggler';

prop(input, 'value', 'Hello');
prop(checkbox, 'checked', true);
attr(button, 'aria-label', 'Open menu');
```

Rule of thumb:

- use `prop()` for live DOM state
- use `attr()` for HTML attributes and ARIA metadata

### Case 3: Manage CSS classes and inline style

Best fit:

- menu open states
- selected items
- dynamic inline geometry or custom properties

Recommended API:

- `classList()`
- `style()`

Examples:

```ts
import { classList, style } from 'domjuggler';

classList(panel, {
  panel: true,
  'panel-open': isOpen,
});

style(panel, {
  '--panel-height': '320px',
  opacity: 1,
});
```

Current caveat:

- object-map `classList()` is the most ergonomic shape for boolean state, while string and array values patch their listed classes

### Case 4: Create a cleanup-aware enhancement scope

Best fit:

- any widget that needs teardown
- pages with navigation or replacement
- features that attach multiple listeners or timers

Recommended API:

- `enhance()`
- `onCleanup()`

Example:

```ts
import { enhance, on } from 'domjuggler';
import { onCleanup } from 'domjuggler/core';

const cleanup = enhance(root, (scope) => {
  const handleResize = () => {
    // recompute layout
  };

  window.addEventListener('resize', handleResize);
  onCleanup(() => {
    window.removeEventListener('resize', handleResize);
  });

  const button = scope.querySelector('button');
  if (!button) {
    return;
  }

  on(button, 'click', () => {
    // do something
  });
});
```

This already maps cleanly to progressive enhancement use cases.

### Case 5: Reactive DOM bindings

Best fit:

- text derived from signals
- classes derived from state
- property updates derived from state

Usage:

```ts
import { enhance, on, text } from 'domjuggler';
import { signal } from 'domjuggler/core';

const [count, setCount] = signal(0);

enhance(root, () => {
  text(label, () => count());
  on(button, 'click', () => setCount((value) => value + 1));
});
```

This model now works for the simple DOM write helpers. Static values still perform one write; accessor values allocate effects owned by the current scope or by the cleanup returned from the helper.

### Case 6: Conditionals and keyed lists

Best fit:

- tabs
- accordion sections
- filtered lists
- item reordering

Recommended API:

- `when()`
- `each()`

Current state:

- anchored DOM region operators
- `when()` swaps branches between paired comment anchors on a boolean flip
- `each()` does keyed reconciliation with DOM moves for persistent keys
- removing a branch or row disposes its child owner and cleanups

This is implemented and exercised by the region browser tests.

### Case 7: Self-owned client root

Best fit:

- tiny applets
- isolated widgets
- embedded calculators
- small dashboard panels

Recommended API:

- `mount()`

Current state:

- `mount()` clears existing children before setup and owns the container contents
- clearing is synchronous; if setup throws, `mount()` does not restore the previous children

### Case 8: Islands for delayed client activation

Best fit:

- accordions
- search overlays
- comments widgets
- newsletter forms
- interactive charts
- anything expensive enough to defer

Recommended API:

- `createIslandRuntime()`
- HTML `data-island`, `data-client`, and `data-props`

Example host markup (the placeholder gives a `visible` island a real box so
`IntersectionObserver` can detect it — an empty zero-height element is
unreliable):

```html
<div
  data-island="newsletter-signup"
  data-client="visible"
  data-props='{"listId":"weekly"}'
>
  <p>Loading…</p>
</div>
```

Example runtime:

```ts
import { createIslandRuntime } from 'domjuggler/islands';

const runtime = createIslandRuntime({
  resolve: (name) => import(`/assets/js/islands/${name}.js`),
});

runtime.start(document);
```

Example island module:

```ts
export function init(element, props) {
  // attach behavior

  return () => {
    // cleanup behavior
  };
}
```

### Case 9: Many small entry points on one page

Best fit:

- documentation pages
- marketing sites
- blogs with a few interactive pockets

Recommended pattern:

- several browser entry modules
- each module enhances its own HTML region
- share state through a normal ESM module

Shared-state pattern:

```ts
// counter-store.ts
import { signal } from 'domjuggler/core';

export const [count, setCount] = signal(0);
```

Then multiple entry files can import the same module URL and share state.

### Case 10: Re-scan newly inserted HTML

Best fit:

- page fragments inserted later
- search results loaded after page load
- docs or blog pages that add content dynamically

Recommended API:

- `runtime.scan(fragment)`

Because `scan()` accepts any `ParentNode`, you can start the runtime once and re-scan only the new subtree you inserted.

## 6. A Practical "How It Is Built" Call Flow

Here is a useful way to read the current codebase from top to bottom.

### Enhancement call flow today

1. Consumer imports from [src/index.ts](../src/index.ts) or [src/dom/index.ts](../src/dom/index.ts).
2. `enhance(root, setup)` in [src/dom/enhance.ts](../src/dom/enhance.ts) creates a root scope via [src/core/root.ts](../src/core/root.ts).
3. `root()` uses [src/internal/owner.ts](../src/internal/owner.ts) to create an owner boundary.
4. The `setup()` callback attaches listeners or writes DOM.
5. Any `onCleanup()` calls made inside the scope register teardown work.
6. Calling the returned cleanup first runs the setup cleanup, then disposes the root owner and its cleanups.

This path is already real and test-covered.

### Island runtime call flow today

1. Consumer calls `createIslandRuntime()` from [src/islands/runtime.ts](../src/islands/runtime.ts).
2. `start()` calls `scan()`.
3. `scan()` uses [src/islands/scan.ts](../src/islands/scan.ts) to collect matching elements.
4. Each element goes through `schedule()`.
5. `schedule()` delegates to [src/islands/strategies.ts](../src/islands/strategies.ts).
6. When the chosen strategy fires, `hydrate()` resolves the module.
7. `normalizeIslandInit()` accepts a few export shapes.
8. The island `init()` runs with the element and parsed props from [src/islands/props.ts](../src/islands/props.ts).
9. The returned cleanup is stored in `active`.
10. `destroy()` or per-element disposal runs cleanup and clears runtime bookkeeping.

This path is also already real enough to use for simple islands work.

## 7. Current Sharp Edges to Keep in Mind

If you are building against the current runtime today, these are the most
important limitations:

- islands background error handling reports through `onError` (defaulting to `console.error`); direct `hydrate()` calls reject to the caller instead
- `each()` keys must be unique, and a row's `render` runs once per key; drive
  per-row content with signals rather than expecting render to re-run on data
  changes for the same key

The safest way to use the current runtime is:

- use `enhance()` for setup/cleanup scoping
- use `on()` for listener lifecycle; inside `enhance()` it is scope-owned automatically, outside a scope keep the returned cleanup
- use `signal()`, `memo()`, and `effect()` for core reactive state and side effects
- use DOM write helpers for targeted one-shot writes or live accessor bindings, and keep the returned cleanup when binding outside an owner scope
- use `when()` and `each()` for conditional and keyed-list DOM regions
- use islands for host-agnostic delayed activation

## 8. How This Fits a Static Site Generator

Pairing `domjuggler` with a static site generator (SSG) such as Eleventy,
Astro, Hugo, Jekyll, or any Markdown-plus-templates tool is one of its most
natural use cases (though far from the only one — the same primitives also drive
JavaScript-owned SPA views via `mount()` plus `when()`/`each()`, with navigation
left to the history API or a small routing library of your choice).

A typical SSG workflow looks like:

- you author source files (Markdown content plus templates/partials)
- the generator emits static HTML, CSS, and copied assets into a build folder
- custom JavaScript lives in an assets directory
- assets are referenced from generated pages by path

From `domjuggler`'s perspective an SSG is a very good fit because it already gives you:

- server-rendered HTML
- clean asset directories
- page templates and partials
- a place to put tiny client entry files

### Integration rule of thumb

Use the generator for:

- HTML generation
- layout structure
- content
- asset copying

Use `domjuggler` for:

- attaching client behavior to that HTML
- managing cleanup
- delaying hydration of specific interactive islands

### The two realistic integration models

#### Option A: Progressive enhancement entries

Best when:

- most of the page is static
- you only need a few interactive pockets

A typical project structure:

```text
src/
  pages/
    index.html
  partials/
    header.html
  assets/
    js/
      counter.js
      mobile-menu.js
    vendor/
      domjuggler/
        index.js
        core.js
        dom.js
        islands.js
```

The generator outputs those files under the build folder's `assets/...` tree.

Example template (templating syntax varies by generator — plain HTML shown):

```html
<section data-counter>
  <p data-label>0</p>
  <button type="button" data-button>Increment</button>
</section>

<script type="module" src="/assets/js/counter.js"></script>
```

Example client file:

```ts
import { enhance, on, text } from '/assets/vendor/domjuggler/index.js';

const root = document.querySelector('[data-counter]');

if (root) {
  enhance(root, (scope) => {
    const label = scope.querySelector('[data-label]');
    const button = scope.querySelector('[data-button]');

    if (!label || !button) {
      return;
    }

    let count = 0;
    text(label, count);

    on(button, 'click', () => {
      count += 1;
      text(label, count);
    });
  });
}
```

This works without touching the fine-grained graph at all, because it relies on:

- static HTML from the generator
- one enhancement entry
- manual event-driven DOM updates

#### Option B: Islands runtime

Best when:

- you want declarative activation in markup
- widgets should hydrate only on demand
- multiple islands may appear on the same page

Example template:

```html
<div
  data-island="newsletter-signup"
  data-client="visible"
  data-props='{"listId":"weekly"}'
>
  <!-- placeholder so the visible island has a real box before hydration -->
  <p>Loading…</p>
</div>

<div
  data-island="mobile-menu"
  data-client="load"
  data-props='{"breakpoint":"(max-width: 768px)"}'
></div>

<script type="module" src="/assets/js/islands-runtime.js"></script>
```

Example runtime bootstrap:

```ts
import { createIslandRuntime } from '/assets/vendor/domjuggler/islands.js';

createIslandRuntime({
  resolve: (name) => import(`/assets/js/islands/${name}.js`),
}).start(document);
```

Example island module:

```ts
export function init(element, props) {
  element.textContent = `Island loaded with ${JSON.stringify(props)}`;

  return () => {
    element.textContent = '';
  };
}
```

This pattern fits any SSG well, because generators already emit the exact kind of HTML contract the runtime wants:

- element
- attributes
- serialized props

### Important bundling note

If you load browser modules directly from generated HTML, the browser cannot resolve bare npm specifiers like:

```ts
import { enhance } from 'domjuggler';
```

unless you also add an import map or a bundling step.

So in practice you usually choose one of these:

1. Bundle your client entry files so `domjuggler` is folded into the emitted browser module.
2. Copy the built `domjuggler/dist` files into your generator's `assets` tree and import them by path.

For a static-site workflow, option 2 is often simple enough during early development.

### Recommended workflow once `domjuggler` is published

1. Keep content and templates in your generator.
2. Keep tiny client entry files in the assets directory.
3. Bundle those entries with `domjuggler` for browser delivery.
4. Use `enhance()` for tiny page behaviors.
5. Use `createIslandRuntime()` when activation timing matters.

### Handling subdirectory hosting

Many generators expose a base-path or host-directory helper for sites deployed
under a subdirectory.

That matters for island dynamic imports because this is fine at root hosting:

```ts
import(`/assets/js/islands/${name}.js`);
```

but may break when the site is deployed under a subdirectory.

A practical pattern is:

1. expose the host directory name on the page shell
2. compute a runtime base path in your client entry

Example template shell (substitute your generator's base-path value):

```html
<html data-host-dir-name="my-subdir">
```

Example runtime helper:

```ts
const hostDirName =
  document.documentElement.getAttribute('data-host-dir-name') ?? '';

const base = hostDirName ? `/${hostDirName}` : '';

createIslandRuntime({
  resolve: (name) => import(`${base}/assets/js/islands/${name}.js`),
}).start(document);
```

### Use cases that fit well

Good matches:

- mobile menus
- docs search overlays
- newsletter forms
- table-of-contents highlighting
- copy-to-clipboard buttons
- delayed comments widgets
- image lightboxes
- small filters and sorters for content lists

Less ideal SSG matches (better served by the `mount()` SPA model instead):

- a big SPA-like application shell driven entirely from static HTML
- a component tree that wants VDOM diffing
- workflows that assume JSX, SSR hydration markers, or a compiler

## 9. Suggested Reading Order for the Repo

If you are onboarding a teammate, this order works well:

1. [README.md](../README.md)
2. [DOMJUGGLER_PLAN.md](../DOMJUGGLER_PLAN.md)
3. [src/index.ts](../src/index.ts)
4. [src/core/cleanup.ts](../src/core/cleanup.ts)
5. [src/core/root.ts](../src/core/root.ts)
6. [src/dom/enhance.ts](../src/dom/enhance.ts)
7. [src/islands/runtime.ts](../src/islands/runtime.ts)
8. [tests/browser/smoke.browser.test.ts](../tests/browser/smoke.browser.test.ts)
9. [src/internal/graph.ts](../src/internal/graph.ts)
10. [src/internal/owner.ts](../src/internal/owner.ts)

That order lets you understand:

- the public intent
- the already-working cleanup model
- the progressive-enhancement story
- the current islands runtime
- the reactive core internals

## 10. Final Takeaway

`domjuggler` already has a solid package boundary and a credible browser-first shape:

- the build is real
- exports are curated
- the core reactive graph is real
- owner-linked cleanup scopes are real
- the islands runtime is already genuinely useful

The DOM layer is now complete: anchored `when()` and keyed `each()` sit on top
of the graph and owner tree. The Post-Milestone 2 Reactive Contract Review is
complete (keep-all verdict), and Milestone 3 (the islands runtime, including the
`onError` path and `visible`/`media` browser coverage) is complete, the
Milestone 4 examples are runnable under `examples/`, and the Milestone 5
hardening pass is complete (dev guards deferred for v1), so the next centerpiece
is the Milestone 6 release documentation polish.

With [src/internal/graph.ts](../src/internal/graph.ts) and [src/internal/owner.ts](../src/internal/owner.ts) implemented and the DOM region operators built on them, the package has clicked into place:

- `when()` and `each()` are anchored DOM operators with owner-scoped disposal
- shared state across small browser entries uses the real core

The best current interpretation of the repo is:

- a complete reactive core and DOM layer
- a working cleanup and owner-disposal model
- reactive DOM bindings plus anchored conditional/list regions, all with cleanup returns
- a complete islands runtime, including the `onError` reporting path and all four activation strategies
- seven runnable examples under `examples/` (Milestone 4), served by `npm run examples:dev`
- a completed hardening pass (Milestone 5): leak-focused tests, a benchmark harness, a size report, a publish-contents gate, and an opt-in cross-browser matrix; dev guards deferred for v1
- a clear next implementation path (Milestone 6 release documentation polish)

## Appendix: Static Site Generator Integration

The integration advice above is generator-agnostic. Map the generic steps onto
whichever SSG you use: its template syntax, its assets/build directories, and
its base-path helper for subdirectory deployments.
