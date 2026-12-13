# AGENTS.md

High-signal guide for coding agents and technical contributors working in this
repository. It exists to prevent three specific mistakes: changing package
boundaries by accident, adding framework-style abstractions the runtime
deliberately avoids, and letting the docs drift out of sync with the code.

For user-facing context read [README.md](./README.md) and
[docs/README.md](./docs/README.md); for internal design and the invariants the
implementation relies on, read [docs/architecture.md](./docs/architecture.md).

## Project Shape

`domjuggler` is a tiny browser-first, ESM-only client-side runtime. Its main use
is progressive enhancement and islands over server-rendered HTML;
JavaScript-owned SPAs are a supported secondary path. Three public layers:

- `core`: fine-grained reactive primitives
- `dom`: DOM-first enhancement helpers
- `islands`: host-agnostic island bootstrapping

Public entry points are `domjuggler`, `domjuggler/core`, `domjuggler/dom`,
`domjuggler/islands`, and `domjuggler/standalone` — the last being the root
surface inlined into one no-bundler file, a packaging artifact rather than a
separate API layer. Do not add exports that exist only in the standalone build.

Package rules: keep `exports` manual and curated, do not expose internals, keep
the package browser-first, and do not add framework-specific helpers. Besides
`dist/`, the tarball ships one file: the agent guide
`skills/domjuggler/SKILL.md`, gated by `scripts/check-pack.mjs`.

## Architecture Guardrails

Keep these intact unless there is an explicit architectural decision to change
them:

- `core` stays DOM-agnostic
- `dom` stays enhancement-first
- `islands` stays host-agnostic
- avoid VDOM patterns, JSX requirements, compiler requirements, and
  framework-style component abstractions
- `enhance()` preserves existing HTML by default
- `mount()` stays conceptually and behaviorally separate from `enhance()`

When in doubt, prefer correctness of reactive graph semantics first, then owner
disposal and cleanup behavior, then package boundary discipline, then DOM
reconciliation performance.

## Reactive Design Rules

The core runtime is a hybrid push-pull graph with lazy memos, synchronous
outer-batch flushing, effect queue deduplication, creation-ordered effect
flushing (which is what lets a region dispose a branch before its bindings
rerun), `Object.is` equality for signal writes, explicit `check`/`dirty` states
for diamond graphs, an `errored` memo state that lets DOM bindings survive
errors after their first run, and owner-tree disposal propagation.

Do not improvise a different reactive model without a deliberate decision and
matching tests. [docs/architecture.md](./docs/architecture.md) § Internal
Invariants records the rules the implementation depends on.

## Deliberate Non-Goals

These were decided, not overlooked — do not "fix" them without a new decision:

- **No published source maps.** They would roughly double the package with
  embedded `sourcesContent`. The split entries stay readable instead.
- **No dev-only DX warnings** (for example, warning when a binding targets a
  missing element). No clean, low-complexity mechanism delivers them to the
  no-bundler audience at zero production cost; the `enhance`-vs-`mount` SSR
  boundary guidance in `docs/dom.md` covers the risk instead.
- **Coverage never gates.** The gate is behavior — the cross-browser matrix,
  leak tests, and example smokes. A threshold invites padding tests.
- **Benchmarks never gate.** Wall-clock numbers are too machine-dependent;
  deterministic complexity properties are locked by tests.
- **Size budgets do gate.** Smallness is a product claim, so raising a budget
  in `scripts/size.mjs` is a reviewed decision, not a way to silence CI.
- **No consistency guarantees for side effects inside memos.** Memos are pure
  by contract (`docs/core.md`). A memo that writes a signal, disposes its
  owner, or reads itself from its cleanups, and a reader that catches a memo's
  error, get best-effort behavior. A case where such a memo's reader ends up
  stale is not a bug to fix with a new graph rule: each rule added for these
  cases opened the next combination.

## Agent Workflow and Change Discipline

Before editing, read this file plus the docs and tests for the area being
changed, inspect `git status --short` and preserve every unrelated change, and
identify the public behavior, package boundary, and lifecycle implications
before choosing an implementation.

While editing:

- keep the change scoped to the requested outcome
- add a regression test for every practical bug fix; prefer behavior-level
  assertions over implementation details
- do not hand-edit generated output (`dist/`, `examples/dist/`, coverage
  reports, or `examples/no-bundler/static-dropin/vendor/`) — use the build and
  sync scripts
- update dependencies through npm so `package.json` and `package-lock.json`
  stay synchronized; never hand-edit lockfile resolutions

Before handoff, decide independently whether the change needs tests, public
documentation, runnable examples, and a changelog entry. Report the checks that
actually ran and any validation that remains.

Committing, pushing, changing the package version, creating tags or GitHub
releases, and publishing to npm are separate actions. Do not perform any of them
unless the user explicitly requests that exact action. A request to prepare a
release does not by itself authorize publishing it.

### Changelog Policy

`CHANGELOG.md` is maintained manually, under the standard `Added`, `Changed`,
`Deprecated`, `Removed`, `Fixed`, and `Security` headings, creating only the
headings needed. The initial 0.1.0 entry needs none, since there is no earlier
release to change from. Do not add noise for tests, internal refactors,
wording-only documentation, or dev-dependency updates unless they change the
supported package, contributor workflow, or user-visible behavior.

**Before 0.1.0 publishes, `## [0.1.0] - Unreleased` is the only section, and it
is the one you edit.** Nothing has shipped, so there is no released behavior to
correct and no version to bump. Fold a user-visible change into the existing
entry by **condensing its wording** so it describes the surface as it will ship.
Do not add an `[Unreleased]` section above it, do not bump the version in
`package.json` for pre-release work, and do not append a running log of how the
initial release was developed.

This regime holds for as long as it takes; several review cycles are expected.
At the cut, replace `Unreleased` in the heading with the release date.
Entry-by-entry keep-a-changelog flow starts only after 0.1.0 is on npm.

## Docs and Examples Rules

When a change affects observable behavior, the public API, scripts, or
workflows, update the docs in the same change before considering the task done.
For library logic changes that alter behavior, lifecycle semantics, constraints,
failure modes, or recommended usage, treat synchronization as part of the
implementation rather than a follow-up.

Explanatory surfaces drift independently, so audit all of them: implementation
comments and public JSDoc next to the affected code, `README.md`, `docs/`
(especially `README.md`, `architecture.md`, `dom.md`, and any per-API guide
whose behavior changed), the agent guide `skills/domjuggler/SKILL.md`, and
`examples/` including their READMEs and the no-bundler demos.

Grep for stale phrases across all `.md` files rather than fixing only the one
you happened to open. This is an audit requirement, not a demand for mechanical
edits: update only the surfaces the change made inaccurate. Routine internal
fixes, renames, and wording-only edits may require no surface changes at all.

When writing docs or examples: describe the library in the present tense;
document `when()` / `each()` with their `(parent, ...)` signatures; keep
static-site integration examples host-level and generic; and do not imply that
host-specific runtime helpers are part of this package.

Public JSDoc stays tight — purpose, parameters, return value, and any genuinely
surprising behavior. `docs/api.md` is the canonical reference and carries the
depth, so do not duplicate its prose into JSDoc.

## Testing Expectations

Run the matching checks while iterating: `npm run test:unit` for core changes,
`npm run test:browser` for DOM or islands behavior, `npm test` for the full
three-engine matrix, and `npm run typecheck` for public API or typing changes.
`CONTRIBUTING.md` § Key Commands lists the rest, including the per-area
documentation, size, retention, and package gates.

Before calling a worktree merge-ready or release-ready, run `npm run check`. If
the environment prevents the complete gate from running, report exactly which
commands passed, which did not run, and why. Never weaken tests, package checks,
sink rules, or size budgets merely to make the gate pass.

A Husky pre-commit hook (installed by `npm install`) runs Biome on staged files
plus `npm run precommit` — whole-project typechecks, unit tests, and Chromium
browser tests. The full three-engine matrix stays in `npm test`, `npm run
check`, and CI. Bypass only when genuinely needed with `git commit --no-verify`.

## Keeping This File Current

Update `AGENTS.md` for meaningful changes to architecture or package
boundaries, the public API surface, the core runtime model, or high-impact
contributor workflow. Do not update it for routine bug fixes, minor test
additions, wording-only edits, or internal renames.

Rule of thumb: if an informed contributor would make a bad decision because this
file is outdated, update it; otherwise leave it alone.
