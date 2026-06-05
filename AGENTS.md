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

> **Reviewing this file is mandatory on every bigger change.** Any change that
> completes a milestone, adds or changes a public API, adds or changes a script
> or workflow, shifts the implementation order, or moves something between "works
> today" and "planned" is not done until `AGENTS.md` has been re-read and updated
> in the same change. See [When To Update This File](#when-to-update-this-file)
> for the exact triggers and the small-change exceptions.

## Project Shape

`domjuggler` is a tiny browser-first, ESM-only client-side runtime. Its main
use is progressive enhancement and islands over server-rendered HTML;
JavaScript-owned SPAs are also possible (a secondary path), so it is not tied to
static sites. It has three public layers:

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
- anchored `when()` conditional regions and keyed `each()` list regions, using paired comment anchors and one owner scope per active branch or row, with owner-linked disposal
- islands scanning, scheduling, hydration guards, explicit disposal, retry-after-failure, and the `onError` background-failure reporting path
- islands `load`, `idle`, `visible`, and `media` activation strategies, with browser coverage for all four

- seven runnable examples under `examples/` (Milestone 4): `enhance-basic`, `mount-basic`, `dynamic-list`, `reactive-bindings`, `async-data`, `islands-basic`, and `multi-entry-shared-state`, each with a real `index.html` plus entry modules, served by `npm run examples:dev` via a dev-only Vite config (`examples/vite.config.ts`); example sources are type-checked via `npm run typecheck:examples`
- Milestone 5 hardening tooling: a size-reporting script (`npm run size`, reports only, `scripts/size.mjs`), publish-contents verification (`npm run check:pack`, gated in `check`, `scripts/check-pack.mjs`), leak-focused tests for every lifecycle surface (`tests/unit/leaks.test.ts`, `tests/browser/leaks.browser.test.ts`), a cross-browser matrix (`npm test` runs Chromium + Firefox + WebKit via the `DOMJUGGLER_BROWSERS` env; `check` stays on Chromium), and a benchmark harness (`npm run bench`, `bench/`)

### Still scaffolded or partial

- Milestone 6 release documentation polish has not started (the `enhance`-vs-`mount` SSR/SEO/no-JS trade plus a final pre-publish docs review)
- development-only DX guards are **deferred for v1**: no clean, low-complexity mechanism delivers dev warnings to the no-bundler audience at zero production cost, so none ship (rationale recorded in `DOMJUGGLER_PLAN.md`)

Milestone 2 (DOM bindings) is complete, the Post-Milestone 2 Reactive Contract Review is complete (keep-all verdict, recorded in `DOMJUGGLER_PLAN.md`), Milestone 3 (islands runtime, including `onError`) is complete, Milestone 4 (seven runnable examples) is complete, and Milestone 5 (hardening) is complete bar the deferred dev guards. The next step is Milestone 6 release documentation polish, then a manual publish.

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

1. ~~Milestone 5 hardening~~ — done: size-reporting script (`npm run size`, reports only), publish-contents verification (`npm run check:pack`, gated in `check`), leak-focused tests, cross-browser matrix (`npm test` runs all three engines), and benchmarks (`npm run bench`). Development-only DX guards were evaluated and **deferred for v1** (no clean zero-production-cost mechanism reaches the no-bundler audience).
2. Milestone 6 release documentation polish: document the `enhance`-vs-`mount` SSR/SEO/no-JS trade (domjuggler brings no SSR of its own) and do a final pre-publish docs review
3. Manual `npm publish` once Milestone 6 is green — no CI/CD, GitHub Actions, or trusted publishing (explicitly out of scope)

The Post-Milestone 2 Reactive Contract Review checkpoint and Milestone 3 (islands runtime, including `onError`) are complete (recorded in `DOMJUGGLER_PLAN.md`).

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

After any bigger change — a completed milestone, a new/changed public API, a new
script or workflow, or anything that shifts "works today" vs. "planned" — update
the docs in the same change before considering the task done. The status claims
live in several places that drift independently, so sweep all of them:

- `README.md` (status, scripts, near-term order, inline examples)
- `AGENTS.md` (Current Truth, Implementation Priorities)
- `DOMJUGGLER_PLAN.md` (milestone status, next steps, checklist)
- `docs/` (especially `README.md`, `architecture.md`, `technical-tutorial.md`,
  `technical-deep-dive.md`, and any per-API guide whose behavior changed)

Grep for stale phrases (e.g. an old milestone number or "not started") across all
`.md` files rather than fixing only the one you happened to open. Routine bug
fixes, internal renames, and wording-only edits do not require a docs sweep.

When writing docs, examples, or explanations:

- clearly separate "works today" from "planned"
- `when()` / `each()` are anchored DOM operators now; document them with their
  current `(parent, ...)` signatures, not the old one-shot return-value shape
- keep static-site integration examples host-level and generic
- do not imply host-specific runtime helpers are part of this package
- keep the split docs learning path current when public behavior changes

## Testing Expectations

If you change a relevant area, prefer running the matching checks:

- `npm run test:unit` for focused core/public-surface changes
- `npm run test:browser` for DOM or islands behavior
- `npm test` for the full suite — unit + browser on Chromium, Firefox, and WebKit (run `npm run test:browser:install` once first)
- `npm run typecheck` for public API or typing changes
- `npm run typecheck:examples` when changing anything under `examples/`
- `npm run lint` for repo-wide formatting/lint validation

If a change affects package shape or exports, also consider:

- `npm run lint:package`
- `npm run lint:types`

## When To Update This File

Reviewing this file is a **mandatory step of every bigger change** — not an
optional afterthought. On any change that completes a milestone, adds or changes
a public API, adds a script or workflow, shifts the implementation order or core
runtime model, or moves something between "works today" and "planned", you must
re-read `AGENTS.md` and update it in the same change before the work counts as
done. This is the same trigger as the docs sweep in
[Docs and Examples Rules](#docs-and-examples-rules), which already lists
`AGENTS.md`. Beyond those triggers, also keep it current whenever stale guidance
would mislead an informed agent.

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
