# domjuggler Technical Tutorial

This guide is for engineers who want to understand how `domjuggler` is structured today, how the pieces are intended to fit together, and how it can be used in static-site workflows.

Important context up front:

- the repository is well scaffolded and build-ready
- the cleanup scope and islands runtime already have useful partial behavior
- the real reactive graph is still not implemented
- several APIs already exist, but some currently behave as one-shot helpers rather than fully reactive bindings

Read this as a "how the system is built and where it is going" tutorial, not as a final consumer API reference.

## 1. The Mental Model

`domjuggler` is split into three public layers:

- `core`: fine-grained reactive primitives
- `dom`: DOM-first enhancement helpers
- `islands`: host-agnostic client bootstrapping for static HTML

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

This is an important part of the scaffold. The public API is curated on purpose, and internal helpers such as island scanning and prop parsing are kept private.

### Build pipeline

The library build is configured in [tsdown.config.ts](../tsdown.config.ts).

What it currently does:

- builds multiple ESM entry points
- targets browsers, not Node
- outputs to `dist/`
- emits declaration files and sourcemaps

The result is a small package shape that works well for static-site or multi-entry browser projects.

### Validation and tests

Validation is spread across a few places:

- [vitest.config.ts](../vitest.config.ts) defines separate `unit` and `browser` projects
- [tests/unit/exports.test.ts](../tests/unit/exports.test.ts) validates the public surface and cleanup scope basics
- [tests/browser/smoke.browser.test.ts](../tests/browser/smoke.browser.test.ts) validates browser DOM access and parts of the islands lifecycle
- [package.json](../package.json) wires `publint` and `attw` into the release checks

This means the scaffold is already "package serious" even though some runtime behavior is still placeholder.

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

[src/core/cleanup.ts](../src/core/cleanup.ts) is one of the most important "already working" pieces in the repo.

It provides:

- `onCleanup(cleanup)`
- `withCleanupContext(fn)`
- `runCleanups(cleanups)`

How it works today:

- `withCleanupContext()` pushes a cleanup array onto an internal stack
- `onCleanup()` appends into the active cleanup array
- `runCleanups()` drains the array in reverse order

This gives the project working LIFO cleanup behavior even before the real owner tree exists.

#### `root()`

[src/core/root.ts](../src/core/root.ts) currently wraps `withCleanupContext()` and gives you a `dispose()` function for the created scope.

Current behavior:

- it creates a cleanup collection boundary
- it lets nested code register cleanups via `onCleanup()`
- calling the returned dispose function tears down the scope

Planned behavior:

- once [src/internal/owner.ts](../src/internal/owner.ts) is implemented, `root()` will be the top of a real owner subtree, not just a cleanup-array wrapper

#### `signal()`

[src/core/signal.ts](../src/core/signal.ts) currently stores a value in closure state and returns:

- a getter
- a setter

What works today:

- reading the current value
- writing a raw value
- writing with an updater function

What is not implemented yet:

- dependency tracking
- `Object.is` equality no-op behavior
- subscriber notification
- graph propagation

#### `memo()`

[src/core/memo.ts](../src/core/memo.ts) is currently a thin accessor wrapper.

Today it behaves like:

- `() => fn()`

It does not yet:

- cache
- track dependencies
- become dirty
- lazily recompute against a graph

#### `effect()`

[src/core/effect.ts](../src/core/effect.ts) is currently a one-shot execution with cleanup capture.

What works today:

- `fn` runs once immediately
- `onCleanup()` calls inside the effect are captured
- if `fn` returns a cleanup function, that cleanup is captured too
- the returned dispose function runs those cleanups

What is not implemented yet:

- reruns on signal change
- unsubscription and resubscription on rerun
- scheduling through a synchronous effect queue

#### `batch()` and `untrack()`

- [src/core/batch.ts](../src/core/batch.ts)
- [src/core/untrack.ts](../src/core/untrack.ts)

Both are currently passthrough scaffolds.

Planned behavior:

- `batch()` will coalesce downstream effect work and flush synchronously on outermost exit
- `untrack()` will suppress dependency collection without changing owner context

#### Graph and owner internals

- [src/internal/graph.ts](../src/internal/graph.ts)
- [src/internal/owner.ts](../src/internal/owner.ts)

These are still placeholders, but the current plan in [DOMJUGGLER_PLAN.md](../DOMJUGGLER_PLAN.md) is now specific enough to build against:

- `SignalNode`, `MemoNode`, and `EffectNode`
- `clean`, `check`, `dirty`, `running`, and `disposed` states
- synchronous flush queue with effect deduplication
- nested owner tree disposal

This is the main unfinished foundation of the project.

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
- [src/internal/utils.ts](../src/internal/utils.ts)

#### `enhance()`

[src/dom/enhance.ts](../src/dom/enhance.ts) is the most useful DOM helper right now.

It:

- creates a reactive root scope using `root()`
- runs a setup function against an existing DOM subtree
- returns a combined cleanup that first runs the setup cleanup, then disposes the root scope

This is the key progressive-enhancement primitive in the current scaffold.

#### `mount()`

[src/dom/mount.ts](../src/dom/mount.ts) is currently just an alias of `enhance()`.

Planned behavior:

- `mount()` will become the "client owns this container" version
- `enhance()` will remain the "preserve existing HTML" version

The plan now explicitly says that future `mount()` should clear owned container children before setup runs.

#### One-shot DOM write helpers

These all accept static values or `MaybeAccessor` values, but they currently resolve the value once:

- [src/dom/text.ts](../src/dom/text.ts)
- [src/dom/attr.ts](../src/dom/attr.ts)
- [src/dom/prop.ts](../src/dom/prop.ts)
- [src/dom/class-list.ts](../src/dom/class-list.ts)
- [src/dom/style.ts](../src/dom/style.ts)

Today:

- `text()` writes `textContent`
- `attr()` sets or removes an attribute
- `prop()` writes a DOM property
- `classList()` normalizes string, array, or object-map input into `className`
- `style()` accepts either a raw CSS string or a property object

These are already useful as small DOM utilities, but they are not yet reactive bindings.

That behavior depends on [src/internal/utils.ts](../src/internal/utils.ts), where `resolveValue()` unwraps a `MaybeAccessor`.

#### `on()`

[src/dom/on.ts](../src/dom/on.ts) is fully useful already.

It:

- adds an event listener
- returns a cleanup function that removes it

This pairs naturally with `enhance()` and the current cleanup scope behavior.

#### `when()` and `each()`

- [src/dom/when.ts](../src/dom/when.ts)
- [src/dom/each.ts](../src/dom/each.ts)

Today they are only one-shot helpers:

- `when()` chooses one branch now and returns its value
- `each()` maps the current array and returns the rendered results

Planned behavior:

- both will move to anchored DOM regions
- `when()` will use paired comment anchors
- `each()` will use keyed reconciliation with head/tail matching plus keyed lookup fallback
- region removal will dispose child owners and cleanups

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
- `onCleanup()`, `withCleanupContext()`, `runCleanups()`
- `root()` as a disposable cleanup boundary
- `enhance()` as a disposable setup scope
- `on()` returning listener cleanup
- islands scanning, scheduling, hydration guards, explicit disposal, and retry-after-failure
- one-shot DOM write helpers as small utility functions

### Still scaffolded

These parts exist but are not yet the final runtime:

- signal dependency tracking
- memo caching and invalidation
- effect reruns
- batching semantics
- `untrack()` semantics
- owner tree disposal propagation
- anchored `when()` regions
- keyed `each()` reconciliation
- reactive DOM bindings
- islands `onError` hook

This split matters a lot when you choose examples or try to build production behavior on top of the current code.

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

    return on(button, 'click', () => {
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
- `on()` handles event listener cleanup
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

- if you pass an accessor function today, it is only resolved once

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

  return on(button, 'click', () => {
    // do something
  });
});
```

This already maps cleanly to progressive enhancement use cases.

### Case 5: Reactive DOM bindings after the core lands

Best fit:

- text derived from signals
- classes derived from state
- property updates derived from state

Planned target usage:

```ts
import { enhance, on, text } from 'domjuggler';
import { signal } from 'domjuggler/core';

const [count, setCount] = signal(0);

enhance(root, () => {
  text(label, () => count());
  on(button, 'click', () => setCount((value) => value + 1));
});
```

Important:

- this is the intended model
- it is not fully reactive yet in the current scaffold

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

- one-shot helper functions only

Planned state:

- anchored DOM regions
- keyed reconciliation
- child owner disposal when a region is removed

This is one of the biggest upcoming implementation areas after the core graph.

### Case 7: Self-owned client root

Best fit:

- tiny applets
- isolated widgets
- embedded calculators
- small dashboard panels

Recommended API:

- `mount()`

Current state:

- `mount()` is just `enhance()` today

Planned state:

- `mount()` will become the explicit "the runtime owns this container" API
- it should be able to clear and rebuild container contents without violating the enhancement-first rules of `enhance()`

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

Example host markup:

```html
<div
  data-island="newsletter-signup"
  data-client="visible"
  data-props='{"listId":"weekly"}'
></div>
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
- share state through a normal ESM module once the reactive core is complete

Planned shared-state pattern:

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
3. `root()` uses [src/core/cleanup.ts](../src/core/cleanup.ts) to create a cleanup collection boundary.
4. The `setup()` callback attaches listeners or writes DOM.
5. Any `onCleanup()` calls made inside the scope register teardown work.
6. Calling the returned cleanup first runs the setup cleanup, then drains root cleanups.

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

If you are building against the scaffold today, these are the most important limitations:

- `signal()` stores values but does not notify anything
- `memo()` recomputes on every read
- `effect()` does not rerun automatically
- `batch()` does not batch yet
- `untrack()` does not suppress tracking yet
- DOM helpers resolve accessors once only
- `when()` and `each()` are not anchored DOM utilities yet
- `mount()` is not behaviorally distinct from `enhance()` yet
- islands background error handling is still missing its explicit `onError` hook

The safest way to use the current scaffold is:

- use `enhance()` for setup/cleanup scoping
- use `on()` for listener lifecycle
- use DOM write helpers for one-shot writes
- use islands for host-agnostic delayed activation
- avoid assuming signal-driven DOM updates until the reactive core is completed

## 8. How This Fits a Static Site Generator Like Harold

This is where `domjuggler` makes the most sense.

Harold's current docs describe a workflow where:

- you author source files under `src/`
- Harold emits static HTML, CSS, and copied assets into `build/`
- custom JavaScript belongs under `src/assets/js`
- templates are written with Handlebars and content with Markdown
- assets are referenced from generated pages with site-aware paths

From `domjuggler`'s perspective, Harold is a very good fit because Harold already gives you:

- server-rendered HTML
- clean asset directories
- page templates and partials
- a place to put tiny client entry files

### Integration rule of thumb

Use Harold for:

- HTML generation
- layout structure
- content
- asset copying

Use `domjuggler` for:

- attaching client behavior to that HTML
- managing cleanup
- delaying hydration of specific interactive islands

### The two realistic Harold integration models

#### Option A: Progressive enhancement entries

Best when:

- most of the page is static
- you only need a few interactive pockets

Typical Harold structure:

```text
src/
  pages/
    index.hbs
  partials/
    header.hbs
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

In this setup, Harold outputs those files under `build/assets/...`.

Example template:

```hbs
<section data-counter>
  <p data-label>0</p>
  <button type="button" data-button>Increment</button>
</section>

<script
  type="module"
  src="{{relativePath 'assets/js/counter.js'}}"
></script>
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

    return on(button, 'click', () => {
      count += 1;
      text(label, count);
    });
  });
}
```

This works even before the fine-grained graph is finished because it relies on:

- static HTML from Harold
- one enhancement entry
- manual event-driven DOM updates

#### Option B: Islands runtime

Best when:

- you want declarative activation in markup
- widgets should hydrate only on demand
- multiple islands may appear on the same page

Example Harold template:

```hbs
<div
  data-island="newsletter-signup"
  data-client="visible"
  data-props='{"listId":"weekly"}'
></div>

<div
  data-island="mobile-menu"
  data-client="load"
  data-props='{"breakpoint":"(max-width: 768px)"}'
></div>

<script
  type="module"
  src="{{relativePath 'assets/js/islands-runtime.js'}}"
></script>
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

This pattern matches Harold especially well because Harold already emits the exact kind of HTML contract the runtime wants:

- element
- attributes
- serialized props

### Important bundling note for Harold users

If you load browser modules directly from generated HTML, the browser cannot resolve bare npm specifiers like:

```ts
import { enhance } from 'domjuggler';
```

unless you also add an import map or a bundling step.

So in practice you usually choose one of these:

1. Bundle your Harold client entry files so `domjuggler` is folded into the emitted browser module.
2. Copy the built `domjuggler/dist` files into Harold's `assets` tree and import them by path.

For a static-site workflow, option 2 is often simple enough during early development.

### Recommended Harold workflow once `domjuggler` is published

1. Keep content and templates in Harold.
2. Keep tiny client entry files in `src/assets/js`.
3. Bundle those entries with `domjuggler` for browser delivery.
4. Use `enhance()` for tiny page behaviors.
5. Use `createIslandRuntime()` when activation timing matters.

### Handling Harold subdirectory hosting

Harold docs expose a `hostDirName` helper for subdirectory deployments.

That matters for island dynamic imports because this is fine at root hosting:

```ts
import(`/assets/js/islands/${name}.js`);
```

but may break when the site is deployed under a subdirectory.

A practical pattern is:

1. expose the host directory name on the page shell
2. compute a runtime base path in your client entry

Example template shell:

```hbs
<html data-host-dir-name="{{hostDirName}}">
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

### Harold-specific use cases that fit well

Good matches:

- mobile menus
- docs search overlays
- newsletter forms
- table-of-contents highlighting
- copy-to-clipboard buttons
- delayed comments widgets
- image lightboxes
- small filters and sorters for content lists

Less ideal matches:

- a big SPA-like application shell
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
- the main unfinished core

## 10. Final Takeaway

`domjuggler` already has a solid package boundary and a credible browser-first shape:

- the build is real
- exports are curated
- cleanup scopes are real
- the islands runtime is already genuinely useful

The missing centerpiece is the actual reactive graph.

Once [src/internal/graph.ts](../src/internal/graph.ts) and [src/internal/owner.ts](../src/internal/owner.ts) are implemented, the rest of the package starts to "click" into place:

- `signal()`, `memo()`, and `effect()` become real
- DOM helpers become live bindings
- `when()` and `each()` become anchored DOM operators
- shared state across small browser entries becomes natural

Until then, the best current interpretation of the repo is:

- a strong scaffold
- a working cleanup model
- a promising islands runtime
- a clear next implementation path

## Appendix: Harold References Used for This Tutorial

These Harold docs were used to ground the integration advice:

- https://www.haroldjs.com/docs/guides.html
- https://www.haroldjs.com/docs/recipes.html
