# domjuggler

Tiny browser-first fine-grained reactivity and islands runtime for static sites.

## Status

This repository is publish-oriented and locally validated, but the runtime is still in its early implementation phase.

The current implementation now includes:

- a verified build, typecheck, unit test, browser test, `publint`, and `attw` pass as of April 23, 2026
- a rechecked `lint`, `typecheck`, and unit test pass as of April 26, 2026
- a real initial reactive core with signal tracking, lazy memos, automatic effects, batching, owner disposal, and `untrack`
- `Biome` for unified code style linting and formatting
- an npm `min-release-age=4` guard in project `.npmrc`
- a curated public surface for the root and islands entry points
- a disposable cleanup scope for `enhance()`
- basic islands lifecycle guards for canceling scheduled load hydration, disposing active islands, and retrying after failed hydration

The main missing work is now the reactive DOM binding layer, anchored conditionals/lists, distinct `mount()` behavior, and the planned islands `onError` path.

## Planned entry points

- `domjuggler`
- `domjuggler/core`
- `domjuggler/dom`
- `domjuggler/islands`

## Tooling

- `biome` for code style linting and formatting
- `tsdown` for library builds
- `typescript` in strict mode
- `vitest` for unit tests
- Vitest Browser Mode with Playwright for browser smoke tests
- `publint` and `attw` for package validation

## Scripts

```bash
npm run build
npm run dev
npm run lint
npm run lint:fix
npm run lint:package
npm run lint:types
npm run typecheck
npm run test
npm run test:browser
npm run check
npm run check:ci
```

## Near-term implementation order

1. Build reactive DOM-first enhancement helpers on top of the core graph.
2. Add anchored conditionals and keyed lists.
3. Harden the generic islands runtime.
4. Add shared-state and multi-entry examples.

## Notes

- The package is ESM-only by design.
- Browser tests require Playwright browser binaries such as `npx playwright install chromium`.
- Harold-specific helpers are intentionally out of scope for this repo.
- The detailed roadmap lives in `DOMJUGGLER_PLAN.md`.
