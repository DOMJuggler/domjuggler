# Contributing

Thanks for contributing! This file covers setup and the day-to-day commands.
[AGENTS.md](./AGENTS.md) is the source of truth for conventions, package
boundaries, and architecture guardrails — read it before changing code.

## Setup

Development requires Node `>=24.11` (see `.nvmrc`; `devEngines` enforces it).

```bash
npm install                    # also installs the Husky pre-commit hook
npm run test:browser:install   # fetch the Playwright browsers (once)
```

`npm test` and `npm run check` run Playwright's full three-engine matrix
(Chromium, Firefox, WebKit engine builds). The pre-commit hook runs unit tests
plus browser tests on Chromium. On some Linux systems the browsers also need
shared system libraries — if one fails to launch, run
`sudo npx playwright install-deps` once. That is the only step that needs
`sudo`.

The npm scripts use POSIX shell syntax for inline environment variables (for
example `DOMJUGGLER_BROWSERS=… vitest run` and `npm_config_dry_run= attw …`), so
run them from a POSIX shell — on Windows use Git Bash or WSL, since `cmd.exe` and
PowerShell do not parse that form. Most scripts need no env var (`vitest run`
defaults to Chromium), so in practice only `npm test` and `npm run lint:types`
are affected.

## Key Commands

```bash
npm run check          # full build, example smoke, lint, types, browser matrix, package checks
npm run check:examples # smoke prepared examples in Chromium under Trusted Types CSP
npm test               # unit + browser tests on all three engines
npm run precommit      # what the pre-commit hook runs
```

For focused work, `AGENTS.md` § Testing Expectations lists the per-area
commands (`test:unit`, `test:browser`, `typecheck`, `check:sinks`, …).
`npm run check` green is the bar for every change.

## Documentation Checks

Three documentation gates run inside `npm run check`:

- `npm run check:links` validates local Markdown links plus canonical GitHub
  links back to this repository, including heading anchors.
- `npm run check:inline` extracts the inline `<script type="module">` blocks
  from the no-bundler example pages and type-checks them against the public
  surface.
- `npm run check:snippets` type-checks **opted-in** documentation snippets.
  Open a fence as ` ```ts verify ` or ` ```js verify ` to opt in. A verified
  fence must be a self-contained module: every import written out, no ambient
  page variables. `ts verify` runs under full strict; `js verify` runs under
  strict `checkJs` with `noImplicitAny` relaxed (prose JavaScript carries no
  annotations). Unmarked fences are never checked — most snippets are
  deliberately partial.

## Size Budgets, Benchmarks, And Coverage

- **Size gates.** `npm run check:size` fails when an entry's
  production-minified gzip closure exceeds its budget (set in
  `scripts/check-size.mjs` with headroom over the current size). Split entries
  use a temporary minified build; the minified standalone artifact is measured
  from `dist/`. Smallness is a core product claim, so raise a budget only as a
  deliberate, reviewed decision.
- **Benchmarks stay advisory.** `npm run bench` reports and never gates —
  wall-clock numbers are too machine-dependent for CI. Deterministic
  complexity properties are locked by tests instead (see
  `tests/unit/owner-detach.test.ts`).
- **Coverage stays optional and non-gating** — a deliberate policy, not an
  oversight. The gate is behavior: the full cross-browser matrix, leak-focused
  tests, and example smokes. A coverage threshold invites padding tests to
  satisfy a number; use `npm run test:coverage` locally to find genuinely
  untested branches.

## Releasing

`prepublishOnly` runs the full gate, so every publish is built fresh and
verified. Releases use a standard, manually maintained
[CHANGELOG.md](./CHANGELOG.md).

Until 0.1.0 publishes, that file has one section — `## [0.1.0] - Unreleased` —
and pre-release changes are folded into it by condensing the existing wording,
not accumulated under a separate `[Unreleased]` heading and not accompanied by
a version bump. It describes the surface as it will ship. Expect that to hold
across several review and iteration cycles. See
[AGENTS.md](./AGENTS.md) § Changelog Policy for the full rule.

From 0.1.0 onward the normal flow applies: itemize user-visible changes under
`[Unreleased]` as they land, then move them into a dated section at the next
release cut.

Publishing does not use npm `--provenance` for now. The release owner should:

1. start from the intended release commit with a clean working tree;
2. synchronize the version in `package.json` and `package-lock.json` (when a
   change is needed, use `npm version <version> --no-git-tag-version`);
3. date the changelog section. For 0.1.0 that means replacing `Unreleased` in
   the `## [0.1.0] - Unreleased` heading with the release date; from the second
   release onward it means moving the accumulated `[Unreleased]` entries into
   `## [<version>] - YYYY-MM-DD` and recreating an empty `[Unreleased]` above
   it;
4. run `npm run check` (also enforced by `prepublishOnly`);
5. review the final release diff and commit it;
6. publish normally with `npm publish`;
7. tag the exact release commit as `v<version>` — the changelog's link
   definitions assume that form — and create the GitHub release from the
   changelog notes.

Preparing release files does not authorize committing, tagging, publishing, or
creating a GitHub release. Agents perform each of those actions only when it is
explicitly requested.

After `0.1.0` is published, run `npm run examples:static` and open the
`cdn-esm-sh` demo to confirm the `https://esm.sh/domjuggler@0.1.0` path
resolves and the counter reacts (it cannot work pre-publish). A dependency-update
bot remains an optional follow-up, not a release blocker.

## Pre-commit Hook

A Husky hook (installed by `npm install` via the `prepare` script) runs Biome
on staged files plus `npm run precommit` — whole-project typechecks, unit
tests, and browser tests on Chromium. The full three-engine matrix remains in
`npm run check` and CI. Bypass the hook only when genuinely needed with
`git commit --no-verify`; `npm run check` still has to pass before the change
lands.

## Boundaries and Docs

- Keep the package boundaries intact: `core` stays DOM-agnostic, `dom` stays
  enhancement-first, `islands` stays host-agnostic, and `exports` stays manual
  and curated. The full "don'ts" list lives in [AGENTS.md](./AGENTS.md).
- When a change affects observable behavior, the public API, scripts, or
  workflows, sweep the docs in the same change (`README.md`, `docs/`,
  `examples/`) — grep all `.md` files for stale phrases rather than fixing
  only the one you opened.
- Never show an HTML-string sink (`innerHTML` and friends) in docs, examples,
  or JSDoc — `npm run check:sinks` gates this. Teaching material uses
  `enhance()` over server-rendered HTML, `<template>` cloning, or
  `document.createElement`. Security-sensitive patterns: [SECURITY.md](./SECURITY.md).
