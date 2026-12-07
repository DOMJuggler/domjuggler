# Contributing

Thanks for contributing! Read [AGENTS.md](./AGENTS.md) before changing code. It
holds the conventions, package boundaries, and design decisions.

## Setup

You need Node `>=24.11` (see `.nvmrc`).

```bash
npm install                    # also installs the pre-commit hook
npm run test:browser:install   # fetch the Playwright browsers (once)
```

If a browser fails to launch on Linux, run `sudo npx playwright install-deps`
once. The npm scripts use POSIX shell syntax, so on Windows run them from Git
Bash or WSL.

The pre-commit hook runs Biome on staged files, then typechecks, unit tests, and
Chromium browser tests. Skip it with `git commit --no-verify` only when you
must, since `npm run check` still has to pass.

## Key Commands

```bash
npm run build          # build dist/
npm run dev            # rebuild dist/ on change
npm run examples:dev   # run the Vite examples with live reload

npm test               # unit + browser tests on Chromium, Firefox, and WebKit
npm run test:unit      # unit tests only, in Node
npm run test:browser   # browser tests on Chromium only
npm run typecheck      # type-check the library
npm run lint           # Biome; lint:fix applies the fixes

npm run check          # the full gate, same as CI
```

Every change must pass `npm run check`. Each gate in it also runs on its own,
for example `check:links`, `check:snippets`, `check:size`, `check:retention`,
`check:pack`, and `test:dist`; `package.json` lists them all. Run
`npm run build` before `check:size`, `check:retention`, and `test:dist`, since
they test `dist/`.

Browser tests must import the library only through `src/index.js` or
`src/{core,dom,islands}/index.js`. `test:dist` reruns them against the build by
swapping those imports: `test:dist:standalone` covers the single-file build and
`test:dist:split` the split entries.

`npm run size`, `npm run bench`, and `npm run test:coverage` are reports that
never gate. Size budgets do gate, so raise one only as a reviewed decision.

## Docs

- When a change affects behavior, the API, or scripts, update `README.md`,
  `docs/`, and `examples/` in the same change.
- Never show `innerHTML` or another HTML-string sink in docs or examples. Clone
  a `<template>` or use `document.createElement` instead.
- Open a docs snippet's fence as ` ```ts verify ` or ` ```js verify ` to have
  `check:snippets` type-check it. It must be a complete module, imports
  included.
- In the README, link with absolute GitHub URLs so the links also work on npm.

## Changelog and Releases

If your change is user-visible, add a line under `[Unreleased]` in
[CHANGELOG.md](./CHANGELOG.md). Leave the version, tags, and publishing out of
your change: only the maintainer releases.
