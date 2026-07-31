# domjuggler Docs

This docs folder is the learning path and reference for `domjuggler`.

## Start Here

1. [Getting Started](./getting-started.md)
2. [Browser without a bundler](./browser-without-bundler.md) — CDN, single-file
   drop-in, and import-map loading with no build step
3. [DOM Guide](./dom.md)
4. [Lifecycle and Cleanup](./lifecycle-and-cleanup.md)
5. [Core Reactivity](./core.md)
6. [Islands](./islands.md)

That order teaches the library from the outside in: first how to use it on a
page or in an app, then how cleanup works, then how the reactive graph and
islands runtime fit underneath. The primary focus is progressive enhancement
and islands over server-rendered HTML; the same primitives also let you build a
JavaScript-owned single-page app when you want one.

## Task Guides

- [Recipes](./recipes.md) shows common user-facing patterns:
  counters, toggles, forms, delegated events, standalone bindings, shared state,
  and rescanning inserted HTML.
- [TypeScript](./typescript.md) covers typing signals, bindings, and island
  props — the types ship with the package, so no `@types` install is needed.
- [API Reference](./api.md) is the canonical public-surface reference and lists
  every public function and type.
- [Architecture](./architecture.md) explains package boundaries and internal
  design choices.
- [Technical Reading Path](./technical-tutorial.md) points maintainers through
  the codebase in a sensible order.
- [Technical Deep Dive](./technical-deep-dive.md) keeps the longer source-tree
  walkthrough.
- [Code Tour](./code-tour.md) is a hands-on, foundation-first curriculum for
  reading the whole source — each phase pairs a file with a trace, an
  experiment, and the test that locks it in.

## What's Included

- `signal`, `memo`, `effect`, `batch`, `root`, `onCleanup`, and `untrack`
- `enhance()` for existing HTML
- `mount()` for owned containers
- reactive `text`, `attr`, `prop`, `classList`, and `style` bindings
- owner-aware `on()` listener cleanup
- anchored `when()` conditional regions
- anchored keyed `each()` list regions
- host-agnostic islands scanning, scheduling, hydration, cleanup, and retry
- islands `onError` reporting for scheduled background failures, and `load` /
  `idle` / `visible` / `media` activation strategies with configurable idle
  timeout and visibility root margin

Runnable examples live under `examples/`. The eight Vite examples run with
`npm run examples:dev`; the static no-bundler demos run with
`npm run examples:static` after syncing the drop-in build.
