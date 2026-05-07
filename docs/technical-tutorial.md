# Technical Reading Path

This file used to be the giant all-in-one tutorial. The practical material is
now split into focused docs so a new user can learn the library without
scrolling through implementation notes.

Read in this order:

1. [Getting Started](./getting-started.md)
2. [DOM Guide](./dom.md)
3. [Lifecycle and Cleanup](./lifecycle-and-cleanup.md)
4. [Core Reactivity](./core.md)
5. [Islands](./islands.md)
6. [Recipes](./recipes.md)
7. [API Reference](./api.md)
8. [Architecture](./architecture.md)

For maintainers who want the older source-tree walkthrough, read
[Technical Deep Dive](./technical-deep-dive.md).

## What To Learn First

Start with `enhance()`, `mount()`, DOM bindings, and cleanup. Those are the
pieces a user touches first.

The minimum useful mental model:

- `signal()` creates reactive state
- `enhance()` attaches behavior to existing HTML
- `mount()` clears and owns a container
- `text()`, `attr()`, `prop()`, `classList()`, and `style()` bind state to nodes
- `on()` attaches listeners and is scope-owned inside `enhance()` or `mount()`
- `onCleanup()` is for timers, observers, subscriptions, and external resources
- islands lazy-load `init()` modules from static HTML markers

## What Not To Assume Yet

These APIs exist, but are not final DOM operators yet:

- `when()`
- `each()`

Today they are one-shot helpers. Do not teach them as live conditional/list DOM
rendering until the anchored-region implementation lands.

The islands runtime is useful today, but explicit `onError` handling for
background hydration is still planned.
