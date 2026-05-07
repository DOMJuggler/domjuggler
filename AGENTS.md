# AGENTS.md

## Purpose

This file is the short, high-signal guide for coding agents and technical contributors working in this repository.

Use it to avoid the most common mistakes:

- overstating what is already implemented
- changing package boundaries accidentally
- drifting away from the agreed implementation order
- creating docs or examples that imply the runtime is more complete than it is

This file is intentionally brief. For deeper context, also read:

1. [DOMJUGGLER_PLAN.md](./DOMJUGGLER_PLAN.md)
2. [docs/README.md](./docs/README.md)
3. [docs/technical-tutorial.md](./docs/technical-tutorial.md)
4. [README.md](./README.md)

## Project Shape

`domjuggler` is a tiny browser-first, ESM-only library with three public layers:

- `core`: fine-grained reactive primitives
- `dom`: DOM-first enhancement helpers
- `islands`: host-agnostic island bootstrapping

Public entry points:

- `domjuggler`
- `domjuggler/core`
- `domjuggler/dom`
- `domjuggler/islands`

Important package rules:

- keep `exports` manual and curated
- do not expose internals in v1
- keep the package browser-first
- do not add framework-specific helpers to the runtime

## Current Truth

Be precise about what works today versus what is planned.

### Already real

- build, typecheck, lint, unit tests, browser tests, `publint`, and `attw` setup
- `src/internal/graph.ts` and `src/internal/owner.ts` as the initial real core runtime foundation
- `signal()` dependency tracking with `Object.is` equality guards
- lazy cached `memo()` with memo equality deduplication for unchanged diamond dependencies
- `effect()` initial runs, automatic reruns, queue deduplication, disposal, and error handling
- `batch()` synchronous outer-batch flushing
- `untrack()` subscription suppression without changing owner context
- `onCleanup()` and `runCleanups()`
- `root()` as an owner-linked disposable cleanup boundary
- `enhance()` as a disposable setup scope
- `mount()` as an owned-root setup scope that clears existing children before setup
- `on()` returning event-listener cleanup and registering it with the current owner scope when present
- reactive `text()`, `attr()`, `prop()`, `classList()`, and `style()` bindings for accessor values, with returned cleanup functions and static values kept as one-shot writes
- islands scanning, scheduling, hydration guards, explicit disposal, and retry-after-failure

### Still scaffolded or partial

- `when()` and `each()` are still one-shot helpers, not anchored DOM operators
- islands `onError` is planned but not implemented yet

Do not describe anchored conditional/list reactivity as finished yet. The simple DOM binding layer now uses the core graph, but the DOM region helpers have not been rebuilt on top of it.

## Architecture Guardrails

Keep these boundaries intact unless there is an explicit architectural decision to change them:

- `core` should remain DOM-agnostic
- `dom` should remain enhancement-first
- `islands` should remain host-agnostic
- avoid VDOM patterns, JSX requirements, compiler requirements, and framework-style component abstractions in v1
- preserve existing HTML by default in `enhance()`
- keep `mount()` conceptually and behaviorally separate from `enhance()`

## Implementation Priorities

Follow this order unless a task explicitly says otherwise:

1. Implement anchored `when()` and keyed `each()`
2. Harden islands error handling and strategy coverage
3. Expand examples and docs

When in doubt, prefer correctness of:

1. reactive graph semantics
2. owner disposal and cleanup behavior
3. package boundary discipline
4. DOM reconciliation performance

## Reactive Design Rules

The current plan is the source of truth for the core runtime. The most important rules are:

- hybrid push-pull graph
- lazy memos
- synchronous outer-batch flushing
- effect queue deduplication
- `Object.is` equality for signal writes
- explicit `check` / `dirty` state behavior for diamond graphs
- owner-tree disposal propagation

Do not improvise a different reactive model without updating the plan first.

## Docs and Examples Rules

When writing docs, examples, or explanations:

- clearly separate "works today" from "planned"
- do not present anchored `when()` / `each()` reactivity as finished
- keep static-site integration examples host-level and generic
- do not imply host-specific runtime helpers are part of this package
- keep the split docs learning path current when public behavior changes

## Testing Expectations

If you change a relevant area, prefer running the matching checks:

- `npm run test:unit` for focused core/public-surface changes
- `npm run test:browser` for DOM or islands behavior
- `npm test` for the full unit + browser test suite
- `npm run typecheck` for public API or typing changes
- `npm run lint` for repo-wide formatting/lint validation

If a change affects package shape or exports, also consider:

- `npm run lint:package`
- `npm run lint:types`

## When To Update This File

Keep this file up to date when major changes would make the current guidance misleading.

Update `AGENTS.md` when there is a meaningful change to:

- architecture or package boundaries
- what is actually implemented versus still planned
- the public API surface or exports
- the implementation order or core runtime model
- high-impact workflow expectations for contributors and agents

Do not update `AGENTS.md` for every small refactor.

Skip updates for:

- routine bug fixes
- minor test additions
- wording-only doc edits
- internal renames that do not change contributor guidance
- small implementation details that do not change how someone should approach the repo

Rule of thumb:

- if an informed agent would make a bad decision because this file is outdated, update it
- if the change is local and does not affect repo-level guidance, leave it alone
