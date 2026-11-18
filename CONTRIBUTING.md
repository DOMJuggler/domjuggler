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
defaults to Chromium), so in practice only `npm test`, `npm run test:dist`, and
`npm run lint:types` are affected.

## Key Commands

`npm run check` green is the bar for every change. The rest are for focused
work while iterating.

```bash
# Build and run
npm run build                 # build dist/
npm run dev                   # rebuild dist/ on change
npm run examples:dev          # the eight Vite examples, live reload
npm run examples:dropin:sync  # copy the standalone build into the no-bundler demo
npm run examples:static       # serve the no-bundler demos over HTTP (file:// won't work)

# Test
npm test                # unit + browser on Chromium, Firefox, and WebKit
npm run test:unit       # unit only (Node) — focused core/public-surface work
npm run test:browser    # browser only, Chromium — DOM and islands behavior
npm run test:dist       # browser suite on built standalone + split output, 3 engines
npm run test:watch      # unit tests in watch mode
npm run test:coverage   # whole-src coverage, unit + Chromium (never gates)

# Types and lint
npm run typecheck            # the library
npm run typecheck:examples   # anything under examples/
npm run typecheck:scripts    # scripts/*.mjs and examples/vite.config.ts
npm run lint                 # Biome check
npm run lint:fix             # Biome check --write

# Gates (all run inside `npm run check`)
npm run check:examples    # smoke built examples in Chromium under Trusted Types CSP
npm run check:standalone  # verify the single-file no-bundler build's shape
npm run check:retention   # cleanup handles must not retain what they tore down
npm run check:sinks       # ban HTML-string sinks from source and teaching material
npm run check:links       # Markdown links and heading anchors
npm run check:snippets    # type-check opted-in docs snippets
npm run check:size        # per-entry gzip budgets
npm run check:pack        # publish-contents verification

# Package validation
npm run lint:package   # publint
npm run lint:types     # attw

# Aggregate
npm run precommit   # what the pre-commit hook runs
npm run check       # the full gate, same as CI
npm run size        # gzip size report (never gates)
npm run bench       # benchmark harness (never gates)
```

Run `check:size`, `check:retention`, and `test:dist` after `npm run build` —
they work on built output.

`test:dist` exists because a bundler or minifier change can alter behavior
while every source test still passes. It reruns the unchanged browser suite
with the tests' imports of `src/index.js` and `src/{core,dom,islands}/index.js`
redirected to the build, so browser tests must reach the library through those
entries only, from `tests/browser/`. Under that redirect, anything else that
resolves into `src/`, including an import inside a helper a test uses, fails
the run with an error naming the import.

## Documentation Checks

Two documentation gates run inside `npm run check`:

- `npm run check:links` validates local Markdown links plus canonical GitHub
  links back to this repository, including heading anchors. It resolves them
  offline, which matters because the README must use absolute GitHub URLs to
  render on npm.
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
  `scripts/size.mjs` with headroom over the current size, and shared with the
  `npm run size` report so the two can never disagree). Split entries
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
