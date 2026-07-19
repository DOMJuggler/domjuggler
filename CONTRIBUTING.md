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

`npm test` and the pre-commit hook run the full three-engine browser matrix
(Chromium, Firefox, WebKit). On some Linux systems the browsers also need
shared system libraries — if an engine fails to launch, run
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
npm run check:examples # smoke prepared example builds in Chromium
npm test               # unit + browser tests on all three engines
npm run precommit      # what the pre-commit hook runs
```

For focused work, `AGENTS.md` § Testing Expectations lists the per-area
commands (`test:unit`, `test:browser`, `typecheck`, `check:sinks`, …).
`npm run check` green is the bar for every change.

## Pre-commit Hook

A Husky hook (installed by `npm install` via the `prepare` script) runs Biome
on staged files plus `npm run precommit` — whole-project typechecks, unit
tests, and the full browser matrix on all three engines. Bypass it only when
genuinely needed with `git commit --no-verify`; `npm run check` still has to
pass before the change lands.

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
