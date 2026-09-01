# AGENTS.md

## Purpose

This file is the short, high-signal guide for coding agents and technical
contributors working in this repository.

Use it to avoid the most common mistakes:

- changing package boundaries accidentally
- adding framework-style abstractions the runtime deliberately avoids
- letting the docs drift out of sync with the code

This file is intentionally brief. For deeper context, also read:

1. [docs/README.md](./docs/README.md)
2. [docs/code-tour.md](./docs/code-tour.md)
3. [README.md](./README.md)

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
- `domjuggler/standalone` (the root surface as one self-contained no-bundler
  file — not a separate API layer)

Important package rules:

- keep `exports` manual and curated
- do not expose internals
- keep the package browser-first
- do not add framework-specific helpers to the runtime

## What the Package Contains

The runtime is implemented across these areas:

- `src/internal/graph.ts`, `src/internal/owner.ts`, and the shared ambient cells
  in `src/internal/execution-context.ts` hold the reactive graph, owner tree,
  and execution context
- `core`: `signal()` with `Object.is` equality guards, lazy cached `memo()` with
  equality deduplication for unchanged diamond dependencies, `effect()` with
  automatic reruns and queue deduplication, `batch()` synchronous outer-batch
  flushing, `untrack()`, `onCleanup()`, and `root()` as an owner-linked
  disposable boundary
- `dom`: `enhance()` (disposable scope over existing HTML) and `mount()`
  (owned-root scope that clears children before setup); reactive `text()`,
  `attr()`, `prop()`, `classList()`, and `style()` bindings (accessor values
  subscribe through effects and return cleanups; static values are one-shot
  writes); `on()` returning listener cleanup and registering it with the current
  owner scope; anchored `when()` conditionals and keyed `each()` lists using
  paired comment anchors with one owner scope per branch or row; `each()` gives
  row renders live item/index accessors and uses native `moveBefore()` when
  available (with an ordering fallback for WebKit)
- `islands`: scanning, scheduling, hydration guards, explicit disposal,
  retry-after-failure, the `onError` background-failure reporting path, the
  `load`, `idle`, `visible`, and `media` activation strategies, and runtime
  `idleTimeout` / `visibleRootMargin` scheduling options; discovery is through
  `scan()`, `init()` is synchronous, default JSON props are `unknown`, concrete
  props require `getProps`, and malformed props/strategy configuration fails
  through `onError`

Supporting tooling:

- eight Vite examples under `examples/` (`enhance-basic`, `mount-basic`,
  `dynamic-list`, `reactive-bindings`, `async-data`, `hybrid-navigation`,
  `islands-basic`, `multi-entry-shared-state`), each with a real `index.html`
  plus entry modules, served by `npm run examples:dev` via a dev-only Vite
  config (`examples/vite.config.ts`); sources are type-checked via
  `npm run typecheck:examples` and production-built via
  `npm run examples:build` — plus two static no-bundler demos under
  `examples/no-bundler/` (`cdn-esm-sh`, `static-dropin`) that load the real built
  artifact over a tiny static server (`npm run examples:static`), kept out of the
  Vite build because they must use the published file, not the `src`-aliased
  build; `npm run check:examples` browser-smokes every built Vite page and the
  copied standalone demo under the Trusted Types CSP (gated in `check`)
- a second, self-contained build for no-bundler browser use
  (`dist/standalone/domjuggler.js`, built by `tsdown.standalone.config.ts`): the
  **same public surface** as the `domjuggler` root entry inlined into one
  import-free file, reachable as the `domjuggler/standalone` specifier. It is a
  packaging artifact, not a new API layer — do not add exports that exist only in
  the standalone build. Its built shape is smoke-checked by
  `npm run check:standalone` (gated in `check`)
- readable split ESM without source maps is built by `tsdown.config.ts`; maps
  are intentionally omitted to avoid roughly doubling the package with embedded
  `sourcesContent`, and must not be enabled without an explicit packaging
  decision. The standalone file stays minified. Size tooling makes a temporary
  minified split build so budgets measure production transport code rather than
  readable published source
- the Node-side tooling (build/release `.mjs` scripts plus
  `examples/vite.config.ts`) is type-checked via `npm run typecheck:scripts`
  (`tsconfig.scripts.json`, relaxed JS profile with `@types/node`); the library
  `tsconfig.json` deliberately excludes these files
- a size-reporting script (`npm run size`, reports only, `scripts/size.mjs`)
  plus gating gzip budgets per entry (`npm run check:size`, gated in `check`,
  `scripts/check-size.mjs`) — split entries are measured from a temporary
  minified build and standalone from its built artifact. Smallness is a core
  product claim, so budgets fail the gate; raising one is a deliberate,
  reviewed decision. Benchmarks stay advisory: wall-clock numbers never gate,
  deterministic complexity properties are locked by tests instead
- local and canonical same-repository GitHub Markdown link/anchor validation
  (`npm run check:links`, gated in `check`, `scripts/check-doc-links.mjs`)
  and opt-in doc-snippet type-checking
  (`npm run check:snippets`, gated in `check`, `scripts/check-doc-snippets.mjs`;
  only fences opened as ```` ```ts verify ````/```` ```js verify ```` are
  checked, must be self-contained modules, and fail the gate if left unclosed)
- inline no-bundler script type-checking (`npm run check:inline`, gated in
  `check`, `scripts/check-inline-scripts.mjs`): extracts the
  `<script type="module">` blocks from `examples/no-bundler/**` and checks
  them against the root public surface
- optional, never-gating coverage (`npm run test:coverage` = unit + browser on
  Chromium, the whole-`src` number; `npm run test:coverage:unit` = the fast
  Node-only view, which under-reports `src/dom`/`src/islands` by design — they
  are exercised by the browser project; reports land in `coverage/`,
  gitignored). Non-gating is the documented policy, not an oversight: the gate
  is behavior (matrix, leak tests, smokes), and a threshold would invite
  padding tests to satisfy a number
- publish-contents verification (`npm run check:pack`, gated in `check`,
  `scripts/check-pack.mjs`)
- a cleanup-handle reachability gate (`npm run check:retention`, gated in
  `check`, `scripts/check-retention.mjs`, needs `--expose-gc`): a cleanup that
  has already run must not still retain the callback, listener, accessor, or
  DOM target it tore down. The library achieves this by building long-lived
  closures in module-scope factories, so the handle's scope chain holds a small
  state shell instead of the setup scope. It runs against built output — both
  the split entries and the standalone bundle — because a minifier that inlined
  those factories would restore the retention while every source-level test
  still passed. Source-level regressions also live in
  `tests/unit/cleanup-handle-retention.test.ts`. `memo()` is the documented
  exception: a disposed memo keeps its cached value, not its computation.
- an HTML-sink source guard (`npm run check:sinks`, gated in `check`,
  `scripts/check-no-html-sinks.mjs`): bans XSS-prone sink usage — `innerHTML`
  and friends, `eval` / `new Function`, `javascript:` URLs — from the library
  source and every teaching surface (README, docs, examples, JSDoc examples).
  Teaching material puts markup on the page with `enhance()` over
  server-rendered HTML, `<template>` cloning, or `document.createElement`;
  genuinely dynamic HTML is sanitized first (e.g. `DOMPurify`). Naming a sink
  in prose is fine; showing its usage form is not. Browser-test fixtures
  funnel through `tests/browser/helpers.ts` (`setBody`/`setHTML`) — the single
  allowlisted fixture exception; empty-body resets use `replaceChildren`. The
  guard's pattern list is locked by unit fixtures in
  `tests/unit/check-no-html-sinks.test.ts` (denylisted, since it quotes the
  banned forms).
- leak-focused tests for every lifecycle surface (`tests/unit/leaks.test.ts`,
  `tests/browser/leaks.browser.test.ts`)
- a cross-browser matrix (`npm test` runs Chromium + Firefox + WebKit via the
  `DOMJUGGLER_BROWSERS` env; `check` runs the same full matrix)
- GitHub Actions CI (`.github/workflows/ci.yml`) installs all Playwright engines
  and runs the complete `npm run check` gate on pushes and pull requests
- a benchmark harness (`npm run bench`, `bench/`)

Development-only DX guards (e.g. warning when a binding targets a missing
element) are intentionally not shipped: no clean, low-complexity mechanism
delivers dev-only warnings to the no-bundler audience at zero production cost.
The residual server/client markup-drift risk is handled by documentation instead
(the `enhance`-vs-`mount` SSR boundary guidance in `docs/dom.md`).

## Architecture Guardrails

Keep these boundaries intact unless there is an explicit architectural decision
to change them:

- `core` should remain DOM-agnostic
- `dom` should remain enhancement-first
- `islands` should remain host-agnostic
- avoid VDOM patterns, JSX requirements, compiler requirements, and
  framework-style component abstractions
- preserve existing HTML by default in `enhance()`
- keep `mount()` conceptually and behaviorally separate from `enhance()`

When in doubt, prefer correctness of:

1. reactive graph semantics
2. owner disposal and cleanup behavior
3. package boundary discipline
4. DOM reconciliation performance

## Reactive Design Rules

The core runtime follows these rules:

- hybrid push-pull graph
- lazy memos
- synchronous outer-batch flushing
- effect queue deduplication
- `Object.is` equality for signal writes
- explicit `check` / `dirty` state behavior for diamond graphs
- owner-tree disposal propagation

Do not improvise a different reactive model without a deliberate decision and
matching tests. `docs/code-tour.md` explains the rationale.

## Agent Workflow and Change Discipline

Before editing:

- read this file plus the documentation and tests for the area being changed
- inspect `git status --short` and preserve every unrelated or pre-existing
  change
- identify the public behavior, package boundary, and lifecycle implications
  before choosing an implementation

While editing:

- keep the change scoped to the requested outcome
- add a regression test for every practical bug fix; prefer behavior-level
  assertions over implementation details
- do not hand-edit generated output (`dist/`, `examples/dist/`, coverage
  reports, or `examples/no-bundler/static-dropin/vendor/`); use the documented
  build and sync scripts
- update dependencies through npm so `package.json` and `package-lock.json`
  stay synchronized; never hand-edit lockfile resolutions

Before handoff, decide independently whether the change needs tests, public
documentation, runnable examples, and a changelog entry. Report the checks that
actually ran and any validation that remains.

Committing, pushing, changing the package version, creating tags or GitHub
releases, and publishing to npm are separate actions. Do not perform any of
them unless the user explicitly requests that exact action. A request to
prepare a release does not by itself authorize publishing it.

### Changelog Policy

`CHANGELOG.md` is maintained manually. Record user-visible additions, behavior
changes, deprecations, removals, fixes, and security changes under the standard
`Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, and `Security` headings,
creating only the headings needed.

Do not add changelog noise for tests, internal refactors, wording-only
documentation, or development dependency/tooling updates unless they change
the supported package, contributor workflow, or user-visible behavior.

**Before 0.1.0 publishes, the `## [0.1.0] - Unreleased` section is the only
section, and it is the one you edit.** Nothing has shipped, so there is no
released behavior to correct and no version to bump. Fold a user-visible change
into the existing entry by **condensing its wording** — rewrite the bullet that
covers that area so it describes the surface as it will ship. Do not:

- add an `[Unreleased]` section above it — that would imply 0.1.0 already shipped;
- bump the version in `package.json` for pre-release work;
- append a running log of how the initial release was developed. A reader of
  0.1.0 wants the shipped surface, not the iterations behind it.

This regime holds for as long as it takes — several review cycles is expected,
and the section is rewritten in place each time. At the cut, replace
`Unreleased` in the heading with the release date. Entry-by-entry
keep-a-changelog flow starts only after 0.1.0 is on npm: from then on, add to a
fresh `[Unreleased]`, move it into `## [x.y.z] - YYYY-MM-DD` at each release,
and never rewrite a released section.

Cutting a release requires an explicit request, and keeps the versions in
`package.json` and `package-lock.json` synchronized.

## Docs and Examples Rules

When a change affects observable behavior, the public API, scripts, or
workflows, update the docs in the same change before considering the task done.
For library logic changes that alter behavior, lifecycle semantics, constraints,
failure modes, or recommended usage, treat synchronization as part of the
implementation rather than a separate follow-up.

The relevant explanatory surfaces live in several places that drift
independently, so audit all of them:

- implementation comments and public JSDoc next to the affected code
- `README.md` (intro, quick start, commands)
- `docs/` (especially `README.md`, `architecture.md`, `dom.md`,
  `code-tour.md`, and any per-API guide whose behavior changed)
- `examples/`, including runnable Vite examples, their READMEs, and no-bundler
  demos

Grep for stale phrases across all `.md` files rather than fixing only the one you
happened to open. This is a synchronization-audit requirement, not a demand for
mechanical edits: update only the surfaces that the change made inaccurate, and
leave already-correct surfaces untouched. Routine internal bug fixes, internal
renames, and wording-only edits may require no surface changes after that audit.
A user-visible bug fix may still require a changelog entry under the separate
policy above.

When writing docs, examples, or explanations:

- describe the library in the present tense — what it does, not its history
- `when()` / `each()` are anchored DOM operators; document them with their
  `(parent, ...)` signatures
- keep static-site integration examples host-level and generic
- do not imply host-specific runtime helpers are part of this package

## Testing Expectations

Run the matching checks while iterating:

- `npm run test:unit` for focused core/public-surface changes
- `npm run test:browser` for DOM or islands behavior
- `npm test` for the full suite — unit + browser on Chromium, Firefox, and
  WebKit (run `npm run test:browser:install` once first)
- `npm run typecheck` for public API or typing changes
- `npm run typecheck:examples` when changing anything under `examples/`
- `npm run examples:build` and then `npm run check:examples` for runnable
  example changes
- `npm run typecheck:scripts` when changing build/release scripts (`scripts/*.mjs`)
  or `examples/vite.config.ts`
- `npm run check:sinks` when adding docs/examples snippets or JSDoc examples
  that put markup on the page
- `npm run check:links` and `npm run check:snippets` when editing Markdown
  (links/anchors always; snippet checking only touches ```` ```ts/js verify ````
  fences)
- `npm run check:inline` when editing the no-bundler example pages
- `npm run check:size` (after `npm run build`) when a change could grow a
  published entry
- `npm run check:retention` (after `npm run build`) when changing how a cleanup
  handle, disposer, or owner teardown closure is built
- `npm run lint` for repo-wide formatting/lint validation

If a change affects package shape or exports, also run:

- `npm run lint:package`
- `npm run lint:types`
- `npm run check:pack`

Before calling a modified worktree merge-ready or release-ready, run
`npm run check`. If the environment prevents the complete gate from running,
report exactly which commands passed, which did not run, and why. Never weaken
tests, package checks, sink rules, or size budgets merely to make the gate pass.

### Pre-commit hook

A Husky pre-commit hook validates before code lands (installed automatically via
the `prepare` script on `npm install`). It runs two stages:

1. `lint-staged` — Biome lint+format on **staged files only** (auto-restaged).
2. `npm run precommit` — whole-project `typecheck` (lib + examples + scripts),
   unit tests, and browser tests on Chromium. These are program-wide, so they
   run in full rather than per-file.

The full Chromium + Firefox + WebKit matrix remains in `npm test`,
`npm run check`, and CI.
Bypass the hook only when genuinely needed with `git commit --no-verify`.

## Keeping This File Current

Update `AGENTS.md` when there is a meaningful change to:

- architecture or package boundaries
- the public API surface or exports
- the core runtime model
- high-impact workflow expectations for contributors and agents

Do not update it for routine bug fixes, minor test additions, wording-only edits,
or internal renames that do not change contributor guidance.

Rule of thumb: if an informed contributor would make a bad decision because this
file is outdated, update it; if the change is local and does not affect
repo-level guidance, leave it alone.
