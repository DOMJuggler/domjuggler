# domjuggler Docs

This docs folder is the learning path and current reference for `domjuggler`.
It should describe what works now, not what we merely plan to build later.

## Start Here

1. [Getting Started](./getting-started.md)
2. [DOM Guide](./dom.md)
3. [Lifecycle and Cleanup](./lifecycle-and-cleanup.md)
4. [Core Reactivity](./core.md)
5. [Islands](./islands.md)

That order teaches the library from the outside in: first how to use it on a
page or in an app, then how cleanup works, then how the reactive graph and
islands runtime fit underneath. The primary focus is progressive enhancement
and islands over server-rendered HTML; the same primitives also let you build a
JavaScript-owned single-page app when you want one.

## Task Guides

- [Recipes](./recipes.md) shows common user-facing patterns:
  counters, toggles, forms, delegated events, standalone bindings, shared state,
  and rescanning inserted HTML.
- [API Reference](./api.md) lists every public function and type that exists
  today.
- [Architecture](./architecture.md) explains package boundaries and internal
  design choices.
- [Technical Reading Path](./technical-tutorial.md) points maintainers through
  the codebase in a sensible order.
- [Technical Deep Dive](./technical-deep-dive.md) keeps the longer source-tree
  walkthrough.

## Current Reality

Already implemented:

- `signal`, `memo`, `effect`, `batch`, `root`, `onCleanup`, and `untrack`
- `enhance()` for existing HTML
- `mount()` for owned containers
- reactive `text`, `attr`, `prop`, `classList`, and `style` bindings
- owner-aware `on()` listener cleanup
- anchored `when()` conditional regions
- anchored keyed `each()` list regions
- host-agnostic islands scanning, scheduling, hydration, cleanup, and retry
- islands `onError` reporting for scheduled background failures, and `load` /
  `idle` / `visible` / `media` activation strategies

Still planned:

- Milestone 6 release documentation polish (the `enhance`-vs-`mount` SSR/SEO/no-JS trade and a final pre-publish docs review)

The seven runnable examples (Milestone 4) are in place under `examples/` (run
them with `npm run examples:dev`), and the Milestone 5 hardening pass is in place
(`npm run size`, `npm run check:pack`, leak-focused tests, the `npm test`
cross-browser matrix, and `npm run bench`); development-only DX guards are
deferred for v1.
