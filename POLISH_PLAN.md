# domjuggler Polish Plan — Docs, Types, and Health Files

Derived from the 2026-06-06 deep code review. This plan covers the
**documentation, developer-experience, and repo-health** improvements only. It
deliberately excludes CI, the repository-URL/publish-metadata fix, and all
release-pipeline automation (see [Out of scope](#out-of-scope)).

Nothing here changes runtime behavior, the public export surface, or the
reactive model. Every item is comments, docs, repo-meta files, or a repo-health
script (P5.1's source-guard gates; P4's coverage is optional and non-gating).

> **Verified against the codebase on 2026-06-07 (`HEAD`).** Every file/line
> citation, the sink counts (src 0 / examples 6 / docs 11 / tests 37), the 12
> resolver sites, and the aliased multi-chunk `.d.ts` re-export were confirmed.
> The P1 go/no-go gate (does JSDoc survive the dts build?) was **pre-confirmed by
> a dry-run spike — result: GO** (see P1's "Critical checkpoint"). Refinements
> from that review are folded in below; the one substantive correction is that
> **only 11 of the 12 island-resolver sites are real `resolve:` callbacks** — the
> 12th (`technical-deep-dive.md:994`) is an illustrative base-path `import()`.
>
> **Re-reviewed 2026-06-07** — every citation above still holds at `HEAD`. This
> pass folds in three refinements: a [review-item key](#review-item-key) so the
> `H*`/`L*`/`M*` codes are legible without the (uncommitted) source review; the
> P5.4 fixture tally corrected to **31 `setBody` + 2 `replaceChildren` + 4
> `setHTML`** (not "33 `setBody`"); and an explicit rule that any island `resolve`
> shown in a JSDoc `@example` uses P5.5's validated/allowlist form — the guard
> does not catch resolvers, so that one is an eyeball check.
>
> **Re-verified 2026-06-10 at `HEAD`** — every count, line citation, and config
> fact above confirmed again. Fixes folded in from that pass: P5.1's scope is
> now a shrinking **exclude-list** (stage 1 covers everything except
> `docs/`/`examples/`/`tests/`, closing the permanent `bench/`+`scripts/` blind
> spot — both verified sink-free); P5.2 names the Trusted-Types enforcement
> point inside `attr`/`prop`; P5.3 also fixes the fetch recipe's pre-existing
> undeclared `results`; P2.1's cite corrected (`flushEffects`' re-entry guard is
> *not* the same condition); the `](javascript:` Markdown-link form added to the
> guard patterns; the `AGENTS.md` denylist rationale made accurate (currently
> sink-free; excluded preemptively).

---

## At a glance

- **What:** docs / DX / repo-health polish only — zero runtime, export, or
  reactive-model changes. From the 2026-06-06 review.
- **Single gate:** `npm run check` green after every item.
- **Five packages:**
  - **P1 (top value)** — convert public-API `//` comments to `/** */` JSDoc so
    they reach `dist/*.d.ts` and editor hover. The dts-survival gate is **already
    pre-confirmed GO** (dry-run, 2026-06-07), so no spike runs — convert directly.
  - **P2** — three doc clarifications: update-timing / sync flush, disposed-memo
    read, one reactive graph per page.
  - **P3** — health files: `CONTRIBUTING.md`, `SECURITY.md` (URL-agnostic until
    H3), `.editorconfig`. None ship (`files: ["dist"]`).
  - **P4 (optional)** — non-gating coverage report; label scope (unit-only vs
    merged) so DOM/islands aren't misread.
  - **P5** — innerHTML / XSS posture: a source-guard banning HTML-string sinks
    repo-wide via a shrinking exclude-list (`docs`/`examples` join after their
    purge; tests optional via P5.4), a
    Trusted-Types-clean guarantee, and purging every sink from teaching material
    (examples/docs use `enhance`/`<template>`/`createElement`; dynamic HTML →
    `DOMPurify.sanitize`), plus `SECURITY.md` caveats for `attr`/`prop` sinks and
    untrusted island names. Byte-free.
- **Out of scope:** CI (H2), repo-URL / publish metadata (H3), release
  automation (M1/M2/M4).
- **Two repo traps:** bare `vitest run` also runs the browser project (pass
  `--project unit`); `.d.ts` is multi-chunk + aliased, so verify the *exported
  name*, not just a grep hit.
- **Order:** **P1 `signal.ts` first** (JSDoc-survival gate pre-confirmed — no
  spike) → P5.1 stage 1 (everything except `docs`/`examples`/`tests`, meta-doc
  denylist wired in) → rest of
  P1 → P2 sweep (+P5.2/P5.3/P5.5) then P5.1 stage 2 (`examples`/`docs`) → P3 →
  *(optional)* P5.4 + P5.1 stage 3, P4.

---

## Scope

In scope:

- **P1 — JSDoc on the public API** (review item H1)
- **P2 — Doc clarifications**: update-timing / synchronous flush (L1),
  disposed-memo read (L2), one reactive graph per page (L3)
- **P3 — Health files**: `CONTRIBUTING.md`, `SECURITY.md`, `.editorconfig` (M3)
- **P4 — Optional, lowest priority**: a non-gating coverage report (L4)
- **P5 — innerHTML / XSS posture**: a source-guard banning HTML-string sinks
  repo-wide via a shrinking exclude-list (`docs`/`examples` join after their
  purge; tests optional via P5.4), a
  Trusted-Types-clean guarantee, purging every sink from teaching material
  (sanctioned patterns only; dynamic HTML via `DOMPurify.sanitize`), and
  `SECURITY.md` caveats for `attr`/`prop` sinks and untrusted island names

### Out of scope

Deferred by current direction; **do not** start these as part of this plan:

- **CI workflows** (H2)
- **Repository URL / publish metadata** (H3) — already tracked separately.
  Note: P3's `SECURITY.md` must stay URL-agnostic until H3 is resolved (see
  [P3.2](#p32-securitymd)).
- **Release automation** coupled to CI/publish: CHANGELOG / Changesets (M1),
  npm `--provenance` (M2), dependency bots / Renovate / Dependabot (M4).

### Review-item key

The 2026-06-06 review is not committed to the repo, so the `H*`/`L*`/`M*` codes
used throughout this plan are spelled out once here:

| Code | What | Lands in |
| --- | --- | --- |
| H1 | JSDoc on the public API | **P1** |
| H2 | CI workflows | *out of scope* |
| H3 | repository URL / publish metadata | *out of scope* (gates `SECURITY.md` wording) |
| L1 | update-timing / synchronous flush | **P2.1** |
| L2 | disposed-memo read | **P2.2** |
| L3 | one reactive graph per page | **P2.3** |
| L4 | non-gating coverage | **P4** |
| M1 | CHANGELOG / Changesets | *out of scope* |
| M2 | npm `--provenance` | *out of scope* |
| M3 | health / community files | **P3** |
| M4 | dependency bots (Renovate / Dependabot) | *out of scope* |

---

## Guardrails (must hold for every change in this plan)

- **No behavior changes.** Pure comments, docs, repo-meta, and two repo-health
  scripts — a gating source-guard (P5.1) and an optional non-gating coverage
  report (P4). No edits to graph/owner/region logic or exports.
- **`npm run check` stays green after each item.** It is the single gate; treat
  red as a stop. *Iteration loop:* `check` runs a fresh build **plus the
  three-engine browser matrix** (minutes per run), which is overkill while
  drafting a pure-docs item (P2, most of P5.3/P5.5). Iterate with the light,
  Node-only loop `npm run lint && npm run typecheck` (add
  `node scripts/check-no-html-sinks.mjs` once P5.1 has landed it), then run the
  full `check` once to close the item.
- **Respect `AGENTS.md`.** Keep package boundaries, the curated `exports`, and
  the reactive model untouched. Follow the docs-sweep rule when editing `.md` —
  and note it also fires on **scripts/workflows** (`AGENTS.md` § Docs and Examples
  Rules): adding the P5.1 guard (a new `npm run check` step) and the P4 coverage
  scripts are workflow changes, so update `README.md`'s command list (and consider
  an `AGENTS.md` mention of the new gate) in the same change.
- **This plan file does not ship.** The package `files` field is `["dist"]`, so
  `POLISH_PLAN.md` (and the new root health files) never enter the tarball;
  `npm run check:pack` will confirm the published file list is unchanged.

---

## Repo realities to keep in mind

Two structural facts about this repo trip up plans that ignore them — both bit an
earlier draft of this one:

- **Two Vitest projects.** `vitest.config.ts` defines a `unit` project (Node) and
  a `browser` project (Playwright). The browser project defaults to **Chromium
  only** (`DOMJUGGLER_BROWSERS ?? 'chromium'`); the full three-engine matrix runs
  only when `DOMJUGGLER_BROWSERS=chromium,firefox,webkit`, which is what
  `npm test` sets. So a bare `vitest run` runs **both** projects (unit +
  browser-on-Chromium), not just the unit tests — any "quick/optional" command
  must pass `--project unit` to stay Node-only. The browser project still needs
  Chromium installed (`npm run test:browser:install`), and on some Linux systems
  its system deps too (`sudo npx playwright install-deps`).
- **Multi-chunk, aliased declarations.** The published types are bundled into
  hashed chunks and re-exported through **aliases** (e.g. `dist/core.d.ts` does
  `import { n as signal } from "./index-<hash>.js"` then `export { …, signal }`).
  The `<hash>` in those chunk filenames changes whenever `dist` is rebuilt, so
  cite the *exported symbol* or the stable facade (`dist/core.d.ts`) — never a
  specific `dist/index-<hash>.d.ts`. A symbol's JSDoc lives on its declaration in
  the chunk; verifying "a string appears somewhere in `dist/*.d.ts`" does **not**
  prove the doc survives the alias hop to where a consumer hovers `signal`. Verify
  against the exported name, not just the file.

---

## P1 — JSDoc on the public API (highest value)

### Problem

Every doc comment in `src/` is a `//` line comment, not a `/** */` JSDoc block.
The declaration emitter discards `//` comments, so the published types
(`dist/*.d.ts`) are bare signatures — the only comments in them are tsdown's
`//#region` markers. A consumer hovering over `signal`, `enhance`, `each`, or
`createIslandRuntime` sees no description at all, even though the source already
contains accurate prose.

### Outcome / acceptance

- Every public export carries a `/** */` doc that appears in `dist/*.d.ts` and in
  editor hover.
- `npm run check` is green; `isolatedDeclarations` still passes; the built `.js`
  is byte-for-byte unchanged (the minifier drops comments — only `.d.ts` grows).

### Approach

Mostly mechanical: the public leaf files already carry correct `//` prose — keep
the wording, change the delimiter `//` → `/** */`. Two tiers:

- **Tier A (all public symbols):** a summary sentence (or two) in `/** */`.
- **Tier B (headline APIs):** also add `@param`, `@returns`, and a short
  `@example`. Headline set: `signal`, `memo`, `effect`, `batch`, `root`,
  `untrack`, `onCleanup`, `enhance`, `mount`, `text`, `attr`, `prop`,
  `classList`, `style`, `on`, `when`, `each`, `createIslandRuntime`.

Keep `@example` snippets minimal and lift them from the existing docs/tests so
they cannot drift from the real API. **Hard rule — every `@example` must be
P5-clean:** the headline set is mostly DOM/islands APIs, so author examples with
P5's sanctioned patterns (`enhance`/`<template>`/`createElement`, a validated
island `resolve`), never a sink. JSDoc lives in `src/`, so P5.1's stage-1 guard —
which lands *before the main P1 conversion pass* (see Suggested sequence) —
backstops it: an `innerHTML` in a published `@example` fails the gate.

**One gap the guard does *not* close:** it bans HTML sinks / `eval`, but a bare
interpolated island `resolve` (`` import(`/islands/${name}.js`) ``) is not a sink,
so it slips through. `createIslandRuntime`'s `@example` is the one place P1
introduces a resolver — author it with P5.5's validated (or allowlist) form by
hand. It is *additional* to P5.5's 11 documented sites (which are docs-only), so
it must be checked by eye, not the guard.

**Overloaded functions** (`effect`, `enhance`, `mount`) — put the JSDoc on the
*overload signatures*, because that is what editor hover and the `.d.ts`
resolve to. The implementation signature can keep a brief internal `//` note.

**What stays `//` (the rule, not just `internal/`):** document only symbols that
reach the published `dist/*.d.ts` — the barrel exports plus reachable types like
`IslandModuleLike`. Everything else keeps `//`: not only `src/internal/*`, but
also the non-exported `dom`/`islands` helpers `bind.ts`, `props.ts`, `scan.ts`,
and `strategies.ts` — they are not barrel-exported and (verified) never leak into
the published declarations, so JSDoc on them would never reach a consumer. The
[checklist below](#files--symbols-checklist) already lists exactly the public
set; treat anything not in it as `//`.

### Critical checkpoint *(pre-confirmed GO — skip the spike)* — does the dts build preserve JSDoc *on the exported name*?

> **Pre-confirmed (dry-run, 2026-06-07): GO.** A throwaway spike converted
> `signal`'s comment to `/** */` with a sentinel + `@example`, ran
> `npm run build:bundler`, and the full JSDoc landed directly on the
> `declare function signal` in the chunk that `dist/core.d.ts` re-exports as
> `n as signal` — so a consumer hovering `signal` sees it. Confirmed by opening
> the chunk (the editor-independent backstop), not just a `dist`-wide grep. Side
> observations that matched the plan: the `.d.ts` chunk hash churned
> (`BkTwjKTT`→`CECYPV6g`) on the one edit, while the `.js` was unaffected. **The
> risk is retired — there is nothing to run before starting P1.**

**The gate is satisfied; do not run the spike.** Convert `src/core/signal.ts` to
real Tier-B JSDoc as the *first edit of the main pass* and proceed — P1's **Final
verification** below (chunk-grep for a *real* doc phrase + an optional `dist`-rooted
hover) re-confirms preservation as a byproduct of the normal `npm run build`, so no
separate go/no-go step is required and there is **no spike residue to clean up**.

The recipe below is **retained only for re-verification** — run it *solely* if
the dts toolchain (`tsdown` / `rolldown-plugin-dts`) changes. It checks the
**exported name, not just the file** (the alias-hop trap in
[Repo realities](#repo-realities-to-keep-in-mind)):

1. Put a `/** */` with a unique sentinel (`@remarks DOMJUGGLER_JSDOC_SPIKE`) on
   `signal`; `npm run build:bundler`; confirm the sentinel sits directly on the
   `declare function signal` that `dist/core.d.ts` re-exports — open the chunk
   (the editor-independent backstop; a `dist`-wide grep hit alone proves
   nothing).
2. Consumer's-eye hover via a scratch `tests/jsdoc-spike-consumer.ts` importing
   `{ signal } from "domjuggler"` — *not* `*.test.ts` (so Vitest ignores it),
   *not* under `examples/` (its `tsconfig` `paths` / `vite` `alias` map
   `domjuggler` → `../src`, so hover there reads source and proves nothing about
   `dist`), *not* at the repo root (outside `tsconfig`'s `include`, so no
   `moduleResolution: Bundler`). The `tests/**/*.ts` include is what makes the
   scratch file resolve through `exports`.
3. Sentinel stripped entirely, or present in the chunk but absent from hover
   (dropped at the alias hop) → stop and fix the pipeline before continuing P1.
4. **Teardown (zero residue):** delete the scratch file; replace the sentinel
   with the real Tier-B JSDoc (on fail: revert to `//` and **pause P1**);
   **rerun `npm run build:bundler`** so `dist` drops the stale sentinel; confirm
   `grep -rn DOMJUGGLER_JSDOC_SPIKE src dist tests` is empty and `git status`
   shows no scratch file left behind.

Standalone reuse is free: `dist/index.d.ts` is what the `./standalone` subpath's
types map to, so JSDoc flows there automatically. `check:standalone` only
inspects the JS, so it is unaffected.

### Files & symbols checklist

| File | Public symbols to document |
| --- | --- |
| `src/core/signal.ts` | `signal` (note the `Setter` updater convention) |
| `src/core/memo.ts` | `memo` |
| `src/core/effect.ts` | `effect` (both overloads) |
| `src/core/batch.ts` | `batch` |
| `src/core/root.ts` | `root` |
| `src/core/cleanup.ts` | `onCleanup` only (leave `runCleanups` as `//` — not in `core/index.ts`) |
| `src/core/untrack.ts` | `untrack` |
| `src/core/types.ts` | `Accessor`, `Setter`, `Cleanup`, `MaybeCleanup`, `MaybeAccessor` |
| `src/dom/text.ts` | `text` |
| `src/dom/attr.ts` | `attr` (cross-ref the ARIA-`false` note) |
| `src/dom/prop.ts` | `prop` |
| `src/dom/class-list.ts` | `classList`, `ClassListValue` |
| `src/dom/style.ts` | `style`, `StyleValue` |
| `src/dom/on.ts` | `on` |
| `src/dom/enhance.ts` | `enhance` (overloads), `DomSetup`, `VoidDomSetup` |
| `src/dom/mount.ts` | `mount` (overloads) |
| `src/dom/when.ts` | `when` |
| `src/dom/each.ts` | `each` |
| `src/dom/region.ts` | `DomContent`, `RegionOptions` (exported via `dom/index.ts`) |
| `src/islands/runtime.ts` | `createIslandRuntime` |
| `src/islands/types.ts` | `IslandActivationStrategy`, `IslandInit`, `IslandModule`, `IslandRuntime`, `IslandRuntimeOptions` (the `onError` `//` block already reads as docs — convert it), **`IslandModuleLike`** (see note) |

**`IslandModuleLike` — visible but not barrel-exported.** It is not in
`islands/index.ts`'s export list, but it is the return type of
`IslandRuntimeOptions.resolve`, so the dts bundler emits it into the published
declarations (it lands in one of the hashed `dist/index-<hash>.d.ts` chunks — don't
cite the hash, it churns per build — and is used in `resolve`). Anyone implementing
`resolve` sees it in hover. **Decision for this
plan: document it** — it is exactly what a `resolve` implementer reads. Keep the
doc focused on the accepted module shapes (named `init`, default function,
default object with `init`), matching `normalizeIslandInit`.

Separately deferred (out of scope here — it is an export-boundary call under
`AGENTS.md`, not a docs change): whether `IslandModuleLike` should be promoted to
a *named* barrel export alongside the other island types, or stay an
emitted-but-unlisted contract helper. Flag it; do not change exports in this plan.

### Verification

- **No spike residue** — the spike is skipped (gate pre-confirmed), so in the
  normal flow there is nothing to clean: you converted `signal.ts` directly.
  *Only if you ran the re-verification recipe:* confirm
  `grep -rn "DOMJUGGLER_JSDOC_SPIKE" src dist tests` returns nothing **and**
  `git status` shows no `tests/jsdoc-spike-consumer.ts` or stray temp `tsconfig`.
- `npm run build`, then grep for a **real** doc phrase from an actual JSDoc (e.g.
  a distinctive word from `signal`'s summary) in `dist/*.d.ts` to confirm
  preservation. (*Only if you ran the recipe:* also confirm
  `grep -rn "DOMJUGGLER_JSDOC_SPIKE" dist` is empty, so no stale sentinel lingers.)
- `npm run typecheck` — `isolatedDeclarations` still satisfied.
- `npm run lint` (or `lint:fix`) — Biome formats JSDoc cleanly; eyeball the
  reflow.
- `npm run check` — full gate green.
- *(Optional)* Manual hover — the chunk-grep above already proves preservation; for
  a consumer's-eye check use the package `exports`, **not `examples/`** (which alias
  to `src` and so prove nothing about `dist`): a throwaway scratch consumer the main
  `tsconfig` includes but outside `examples/` (e.g. `tests/jsdoc-spike-consumer.ts`,
  not `*.test.ts`) doing `import { signal } from "domjuggler"` shows the real
  description; delete it after. (A repo-root file isn't in the `tsconfig` `include`,
  so it may not use Bundler resolution — see the spike note.)
- `npm run size` — `.js` closures unchanged; the `.d.ts` growth is trivial
  gzipped.

### Risks / gotchas

- Biome may reflow long JSDoc lines — run `lint:fix` and review.
- Verify hover shows *per-overload* text for `effect`/`enhance`/`mount`.
- Keep `@example` blocks tiny and copied from already-tested docs so they do not
  rot.

---

## P2 — Doc clarifications (cheap; one docs-sweep)

These are additive clarifications of existing behavior, not behavior changes, so
a targeted edit plus a quick stale-phrase grep is enough (per `AGENTS.md`).
Present tense throughout.

### P2.1 Update timing / synchronous flush (L1)

- **Where:** new short "Update timing" subsection in `docs/core.md` near
  `batch()`, plus one bullet in `docs/technical-deep-dive.md` §7 (Sharp Edges).
- **Content:** outside `batch()`, each signal write flushes its dependent
  effects synchronously before the next statement runs; writes made *inside* an
  effect (or any running computation — memos defer identically via
  `executionDepth`) are queued and deduplicated; wrap multi-write event handlers
  in `batch()` to coalesce. This differs from frameworks that auto-batch event
  handlers.
- **Cite:** the `flushIfNeeded` guard (`batchDepth === 0 && executionDepth === 0
  && !flushing`) in `src/internal/graph.ts`. (`flushEffects` guards re-entry
  differently — `flushing` / `batchDepth > 0` / empty queue, **no**
  `executionDepth` — so don't describe the two as the same condition.)

### P2.2 Disposed-memo read (L2)

- **Where:** `docs/technical-deep-dive.md` memo section, plus one line in the
  `docs/core.md` `memo()` behavior list.
- **Content:** reading a memo after its owner is disposed returns the last cached
  value; it throws only if the memo was disposed before it ever computed.
- **Cite:** `readMemo` in `src/internal/graph.ts`.

### P2.3 One reactive graph per page (L3)

- **Where:** a short "One instance per page" note in `docs/architecture.md` under
  Package Boundaries; cross-link the existing esm.sh-subpath warning already in
  `docs/browser-without-bundler.md` (the single-specifier note).
- **Content:** the reactive graph is module-singleton state, so load exactly one
  copy of domjuggler per page — do not mix the standalone build with the chunked
  build, or two different CDN specifiers, or signals from one copy will not drive
  effects in the other.

### Verification (P2)

- Docs-only: `npm run check` is unaffected but run it anyway to stay honest.
- Re-read each edited doc for present tense and accuracy against the cited source
  lines.
- `grep` across `*.md` for contradicting phrasing before closing the item.

---

## P3 — Health / community files (M3)

All three live at the repo root and do **not** ship (the `files: ["dist"]`
allow-list keeps them out of the tarball; `check:pack` confirms).

### P3.1 CONTRIBUTING.md

Thin, pointing at `AGENTS.md` as the source of truth. Include:

- prerequisites: Node `>=24.11`, `npm install`, then `npm run test:browser:install`
  to fetch the Playwright browsers
- **Linux system deps:** because `npm test` and the pre-commit hook run the full
  three-engine matrix, note (mirroring the README's conditional phrasing) that on
  some Linux systems the browsers also need shared libraries — run
  `sudo npx playwright install-deps` once if an engine fails to launch. This is
  the only step that needs `sudo`.
- key commands: `npm run check` (the gate), `npm test`, `npm run precommit`
- the Husky pre-commit hook and when to `git commit --no-verify`
- the package-boundary "don'ts" (link `AGENTS.md`) and the docs-sweep
  expectation

### P3.2 SECURITY.md

- Supported versions (pre-1.0: the latest `0.x`).
- Reporting channel. **Until H3 is resolved, stay URL-agnostic:** report via
  email (`julian.cwirko@gmail.com`) and/or a GitHub private security advisory on
  the canonical repo, **without hardcoding the disputed org path**. Revisit the
  wording when H3 lands.

### P3.3 .editorconfig

Mirror Biome's effective formatting — its defaults plus `biome.json`'s explicit
settings (`indentStyle: space`, `lineEnding: lf`; `biome.json` is silent on indent
width / final newline / trailing whitespace, so those values match Biome's
defaults) — so non-Biome editors match:

```ini
root = true

[*]
charset = utf-8
end_of_line = lf
indent_style = space
indent_size = 2
insert_final_newline = true
trim_trailing_whitespace = true

[*.md]
trim_trailing_whitespace = false
```

### Verification (P3)

- `npm run check:pack` — published file list still `dist/` + metadata only.
- These files are not covered by the `lint-staged` glob
  (`*.{ts,mts,cts,js,mjs,cjs,jsx,tsx,json,jsonc}`), so they need no Biome
  formatting pass; still run `npm run lint` to confirm the repo stays clean.

---

## P4 — Optional non-gating coverage (L4, lowest priority)

Only if wanted; it never gates, matching the `size`/`bench` philosophy.

- Add the dev dep `@vitest/coverage-v8` (pin a version; `min-release-age=4`
  applies on install).
- Add a coverage block in `vitest.config.ts`: provider `v8`,
  `include: ['src/**']`, reporters `['text', 'html']`, thresholds
  **advisory/none**.
- **Pick a scope deliberately** — `vitest run --coverage` (no `--project`) runs
  *both* the unit and browser projects (browser on Chromium by default — see
  [Repo realities](#repo-realities-to-keep-in-mind)), so coverage is **not** the
  zero-friction report it sounds like: it still needs Chromium installed and runs
  the (slower) browser tests. Resolve the unit-vs-browser tradeoff up front rather
  than papering over it:
  - **Option A — `test:coverage:unit` = `vitest run --project unit --coverage`.**
    Friction-free (Node only), but it **under-reports**: most of `src/dom` and
    `src/islands` is exercised by the *browser* project, so they will show up
    largely uncovered. If you ship this, label the report "core-graph coverage"
    so the low DOM/islands numbers are not mistaken for gaps.
  - **Option B — merged unit + browser coverage** (`vitest run --coverage` across
    both projects, or run each and merge reports). Accurate whole-`src` number,
    but needs Chromium installed and a little more config. Keep it on the
    **default single engine** — coverage from Chromium alone is complete; setting
    `DOMJUGGLER_BROWSERS` to all three just reruns identical tests on three
    engines for no extra coverage.
  - Recommendation: start with **A** as the everyday command for fast feedback,
    and document **B** as the "true coverage" run. Whichever you wire as
    `test:coverage`, name it for what it measures.
- **Do not** add any coverage command to `npm run check`. `coverage/` is already
  gitignored and Biome-ignored.

### Verification (P4)

- The chosen `test:coverage*` script(s) produce a report.
- `npm run check` is unchanged (coverage is not wired into the gate).

---

## P5 — innerHTML / XSS posture (byte-free; no library behavior change)

### Context

domjuggler's *internals* touch no HTML or script sink: `text()` writes
`textContent`, region operators write through `replaceChildren`/`insertBefore`/
`createComment`, and the islands runtime loads modules via a plain dynamic
`import()` — no `eval`/`Function`, no `<script>` injection. **`src/` contains zero
HTML-string sinks.** Two caveats keep that honest, both the *caller's*
responsibility (not the library's): `attr()` is `setAttribute` and `prop()` is a
raw `node[name] =`, so passing **untrusted** values to sink-y names —
`attr(el, "href"|"src"|"on*", …)` or `prop(el, "innerHTML"|"srcdoc", …)` — is an
XSS path the library cannot prevent (documented in P5.2 / `SECURITY.md`).

This item makes the sink-free internals an enforced contract *and* extends the
same discipline to every **teaching surface — every place a developer actually
reads**: the root `README.md`, JSDoc `@example` hover, docs recipes, examples,
demos, and island `resolve` snippets. None may **teach** an XSS-prone sink — even
a trivial static `` `<button>…` `` assignment, or an interpolated island
`resolve`, trains the wrong reflex. **Tests are excluded from the core guard** —
trusted static fixtures are not teaching material; an *optional* P5.4 funnels
every fixture through one allowlisted helper and extends the guard there, if you
want the stricter "no HTML-string fixtures anywhere" invariant. No library API or
bytes change.

**Banned sink set** (in source, and in any example/doc as a *taught* pattern):
assignment/call forms of `innerHTML`, `outerHTML`, `insertAdjacentHTML`,
`document.write`/`writeln`, `setHTMLUnsafe`, `parseHTMLUnsafe`,
`Range.createContextualFragment`, plus the adjacent footguns `eval`,
`new Function`, and `javascript:` URLs. **Discouraged but not hard-failed:**
`DOMParser.parseFromString(…, 'text/html')` yields an *inert* document (scripts
never run), so it is a legitimate parse — we simply don't teach moving its output
into the live tree unsanitized. The **sanctioned** ways to put markup on the page, in priority
order:

1. **`enhance()` over server-rendered HTML** — the markup lives in `.html`; JS
   only binds. This is domjuggler's primary path and the best teaching default.
2. **Client-owned structure without strings** — clone a declarative
   `<template>` (`scope.replaceChildren(tpl.content.cloneNode(true))`) or build
   nodes with `document.createElement`, then bind with `text`/`attr`/`when`/…
3. **Genuinely dynamic external HTML (last resort)** — sanitize first:
   `DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true })`, then insert. Never the
   raw sinks above. The sanitizer is a *consumer* dependency shown in the
   example — it is **not** added to the package.

### P5.1 Source-guard: ban the sink set repo-wide

- **Outcome:** a new `scripts/check-no-html-sinks.mjs` (zero-dep node, covered by
  `typecheck:scripts`) that scans for the banned **usage forms** (assignment/call
  patterns — so prose that merely *names* `innerHTML` in a warning is not flagged)
  and exits non-zero on any hit. Wire it into `npm run check`, early (right after
  `lint`). It follows the *convention* of the existing `scripts/check-*.mjs`
  (zero-dep node, wired into `check`, typecheck-covered) but **not** their file
  access: `check-pack.mjs` reads `npm pack` output and `check-standalone.mjs` reads
  one fixed file, so neither walks a source tree. This guard needs its own
  enumeration — **use `git ls-files --cached --others --exclude-standard`** (see
  exclusions below) — a genuinely new capability, not a copy-paste base. The
  bare-token patterns need a context guard so docs can still *name* the danger:
  `javascript:` is flagged only in a string-literal/URL position (preceded by a
  `'`/`"` quote, as in `href="javascript:…"`) or a Markdown link target
  (`](javascript:`), never a prose backtick mention
  (`` `javascript:` ``) — so `SECURITY.md` can warn about `javascript:` URLs
  without tripping its own guard. Same idea for `eval`/`new Function`: match the
  call form with a word boundary (`\beval\(`, so `retrieval(` is not a hit), not
  the bare word.
- **Staged scope — a shrinking exclude-list, narrowed only as each surface
  becomes clean** (so `npm run check` stays green at every step; scanning a
  still-dirty surface would fail the gate immediately). Express the stages as
  *path exceptions over everything enumerated*, not as an include-list — an
  include-list permanently misses the surfaces nobody thought to add:
  - **Stage 1 — everything except `docs/`, `examples/`, and `tests/`, *before
    the main P1 conversion pass*.** It lands right after the one-file
    `signal.ts` start (see Suggested sequence). This covers `src/` and root
    `*.md` — and also `bench/`, `scripts/`, `.husky/`, `.vscode/`, and the root
    configs, which an include-list would never reach (all verified sink-free on
    2026-06-10, so stage 1 is green from day one). Apply **the meta-doc denylist
    (`POLISH_PLAN.md`, `AGENTS.md`) from this first pass**, or this plan file
    self-fails the gate (it names the banned sinks deliberately, 20+ times).
    New root files need no special casing: `SECURITY.md`/`CONTRIBUTING.md` are
    picked up automatically once P3 adds them (the `--others` flag below is what
    makes them visible *before* they're committed). The guard backstops JSDoc
    `@example`s in `src/` the moment P1 writes them.
  - **Stage 2 — drop the `examples/` + `docs/` exception (every file type:
    code, `.html`, *and* `examples/**/*.md` / `docs/**.md`), *right after*
    P5.3** purges their 6 + 11 sinks. This *must* follow the purge, not precede
    it. **The scan must cover example READMEs:** one of the 6 example sinks is
    in `examples/islands-basic/README.md:93`, so a scope that only matched
    example *source* files would leave it (and silently undercount); the "6"
    already includes it.
  - **Stage 3 — *(optional)* drop the `tests/**` exception, after P5.4**
    converts the fixtures (the guard can't scan unconverted fixtures). After
    stage 3 the scope is simply *everything enumerated minus the denylist* — no
    path carve-outs left.
  - **Always excluded:** build output and vendored copies — `dist/`,
    **`examples/dist/`**, **`examples/no-bundler/static-dropin/vendor/`**,
    `node_modules/`, `coverage/` — plus the guard script itself and two
    prose-meta docs: `POLISH_PLAN.md` (genuinely needs it — it shows the banned
    assignment forms verbatim, e.g. `template.innerHTML = html`) and `AGENTS.md`
    (**currently sink-free** — verified 2026-06-10 — so its exclusion is
    preemptive: the docs-sweep may add gate documentation there that shows the
    banned forms). **Two different exclusion mechanisms, don't conflate them:** the
    gitignored artifacts fall out *for free* via `--exclude-standard` below, but
    the guard script + `POLISH_PLAN.md` + `AGENTS.md` are **tracked**, so they
    must be dropped by an explicit **in-script denylist** — `git ls-files` *will*
    list them otherwise (`POLISH_PLAN.md` alone carries 20+ `innerHTML`
    mentions, and would self-fail the gate). **Enumerate with `git ls-files --cached --others
    --exclude-standard`** — the `--others --exclude-standard` is load-bearing: bare
    `git ls-files` lists only *tracked* files, so a freshly-authored but
    un-`git add`ed `SECURITY.md`/`CONTRIBUTING.md` (P3) would slip the gate and give
    a false green during local `npm run check`; `--others` adds untracked files
    while `--exclude-standard` still honors `.gitignore`. That combination skips
    every gitignored artifact (`dist/`, `examples/dist/`, `coverage/`,
    `node_modules/`) *and* covers new-but-uncommitted root docs, so stage 2's
    `examples/` scan never trips over the minified `…innerHTML=…` in `examples/dist/`
    built output (the source `examples/` sink count is **6** precisely because it
    excludes that build output). If you walk the FS instead, mirror `biome.json`'s
    ignore list, which already excludes `examples/dist` and the `static-dropin/vendor`
    copy. The guard is a node script,
    so it uses lookahead to match the *assignment* form precisely (`.innerHTML =`,
    not the `===` of an assertion), so the eventual test scan never trips on
    assertions. One hygiene fix to land with stage 1: add `.claude/` to
    `.gitignore` — it is currently untracked *and* unignored, so `--others`
    would feed any future local agent-settings files there into the scan;
    ignoring it keeps them out of both git and the guard.
- **Limits (state honestly):** it is static text-matching, so it catches literal
  sink tokens but **not** dynamic sink access — `prop(el, "innerHTML", x)`,
  `el[name] = x`, or an aliased reference all slip through. It blocks the obvious
  regression and stops teaching the footgun; it is **not** a security boundary.
  Best-effort extra: also flag `prop(…, "innerHTML"|"outerHTML"|"srcdoc", …)`
  literals.
- **Note:** this is a *gating* repo-health check (distinct from P4's optional
  non-gating coverage) — the Guardrails wording was updated so the two scripts
  are not conflated.
- **Verify (per stage):** green now (every stage-1 surface is clean). At each
  stage, drop a banned form into a file *that stage already covers* (stage 1: a
  `src` file and a `bench`/`scripts` file; stage 2: an `examples` and a `docs`;
  optional stage 3: a `tests/*.test.ts`), confirm the guard fails, then revert.
  For stage 3 also confirm it stays silent for `tests/browser/helpers.ts`.
- **Verify the *negative* too — this is the harder half.** The guard's real
  failure mode is false positives on the docs that *teach* the danger, so before
  wiring it into `check` assert it stays **silent** on: prose that names a sink
  without an assignment (`…into innerHTML.` — exactly the existing
  `docs/getting-started.md:120` comment), `` `javascript:` `` in a prose backtick,
  and `eval` / `new Function` named but not called. These are precisely the forms
  `SECURITY.md` (P5.2/P5.5) will contain — if any trips, tighten the context guard
  first.

### P5.2 Trusted-Types-clean guarantee (docs; byte-free)

- **Content:** domjuggler uses **no HTML sink and no script sink** — no
  HTML-string assignment, no `eval`/`Function`, no `<script>` injection; islands
  load via dynamic `import()`, which CSP `script-src` governs (not Trusted
  Types). So a site can enable `require-trusted-types-for 'script'` and every
  raw-string assignment to a **TT-covered DOM injection sink** (`innerHTML`,
  `<script>.src`, …) in *user* code is blocked at the platform level — it throws
  unless the app installs a default policy that converts (and ideally sanitizes)
  the string — while domjuggler keeps working (it never assigns such strings).
  State this as a guarantee backed by P5.1 — but **don't oversell it**: Trusted
  Types does *not* cover `javascript:`/URL attributes, so those still need URL
  validation (see the caveat below). TT is not "catches all XSS".
- **Caller-side caveat (`SECURITY.md`):** the guarantee is about the library, not
  every value you pass it. `attr()` and `prop()` are *fully generic*
  ([attr.ts:20](src/dom/attr.ts#L20) is `setAttribute`,
  [prop.ts:13](src/dom/prop.ts#L13) is `node[name] =`), so warn **by category,
  and say the list is not exhaustive**: URL-bearing attributes/properties
  (`href`/`src`/`action`/`formaction`), event-handler attributes (`on*`),
  iframe/document HTML sinks (`srcdoc`), script-loading/text sinks
  (`<script>.src`/`.text`), and parser / string→DOM sinks. Binding untrusted
  values to any of these is the *caller's* XSS surface — point at
  validating/sanitizing URLs and never binding untrusted `on*`. Name the
  enforcement point too: under TT enforcement those misuses throw *from inside*
  domjuggler's binding write (`prop`'s `node[name] =` / `attr`'s
  `setAttribute`), because the library is the conduit for the caller's string —
  that is the policy working (the footgun fails closed for TT-covered sinks),
  not a domjuggler bug; saying so explicitly preempts "Trusted Types broke
  domjuggler" reports. Phrase every
  warning by *naming* the API in prose — never show the assignment form — so the
  docs stay guard-clean.
- **Where:** a short "Trusted Types / no HTML sinks" note in
  `docs/architecture.md` (or `docs/technical-deep-dive.md` §7), cross-linked
  from `SECURITY.md` (P3.2) and the existing innerHTML warning in
  `docs/getting-started.md`. Present tense; fold into the P2 docs-sweep.
- **Optional:** a browser test that sets a `require-trusted-types-for` CSP and
  asserts `enhance`/`mount`/`text`/`when`/`each` do not throw. Nice-to-have —
  the source-guard is the real enforcement.

### P5.3 Purge the sinks from all teaching material

The heaviest item: rewrite every user-facing usage to a sanctioned pattern so no
example or doc models a sink. Today that is **6 in `examples/`, 11 in `docs/`,
0 in `src`** (tests untouched).

- **Static structure** shown as `scope.innerHTML = "<static markup>"` inside
  `mount()` → move the markup into a declarative `<template>` (or the example's
  `index.html` for an `enhance()` demo) and clone it, or build it with
  `createElement`. Prefer shifting examples toward **enhance-first** where it
  reads naturally — it demonstrates the library better anyway. **Sweep the
  adjacent prose, not just the sink:** `docs/getting-started.md:120` is a comment
  (`// …Do not interpolate untrusted data into innerHTML.`) sitting directly above
  the sink at :121 — once that sink is rewritten, update or drop the comment so it
  doesn't dangle referring to code that no longer exists.
- **The fetch-results recipe** (`docs/recipes.md` ~277–285) is the real "blindly
  pass everything" case → replace `template.innerHTML = html` with
  `results.append(DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true }))` (drop
  the now-unused `template` line), then `runtime.scan(results)`. While in there,
  fix the snippet's pre-existing bug: `results` is used (`results.append(…)`,
  `runtime.scan(results)`) but never declared — add a
  `const results = document.querySelector(…)` line. Because it
  scans HTML it did not author, this recipe **must** use an allowlist `resolve`
  (P5.5), not interpolation — sanitizing does *not* strip `data-island`/
  `data-props` (DOMPurify keeps `data-*`), so an injected `data-island="../evil"`
  would otherwise become an `import()`.
- **Test fixtures are out of scope here** — they are handled in P5.4.

### P5.4 (optional) Funnel test fixtures through one allowlisted helper

**Optional tidy-up — not core.** Tests are neither a teaching surface nor an XSS
vector, so this buys repo *consistency* ("no HTML-string fixtures except one
helper"), not safety. Do it only if you want that invariant. Confirmed safe: the
37 usages are all plain writes — **33 on `document.body`** (of which 2 are
empty-string clears and 1 is a multi-line template) **plus 4 on a local element**;
**0 reads/asserts** — so a wrapper doing the identical assignment is
behavior-preserving. The conversion splits as **31 `setBody` + 2 `replaceChildren`
+ 4 `setHTML` = 37**.

- **Helper:** a new `tests/browser/helpers.ts` exporting `setBody(html)` (the 31
  non-empty `document.body` fixtures) and `setHTML(el, html)` (the 4 element
  fixtures) — thin wrappers that assign `innerHTML` from trusted, test-authored
  static markup. This is the **only** file the guard allowlists. (The 2
  empty-string clears use `replaceChildren()`, no helper — see the conversion
  rules below.)
- **Convert the 37 call sites** (all in `tests/browser/*.test.ts`; unit tests
  have none): `document.body.innerHTML = "<x>"` → `setBody("<x>")`;
  `el.innerHTML = "<x>"` → `setHTML(el, "<x>")`;
  `document.body.innerHTML = ""` → `document.body.replaceChildren()` (no helper).
  The lone multi-line template (`smoke.browser.test.ts:103`) passes straight
  through as a `setBody(\`…\`)` argument.
- **Safe by construction:** each wrapper performs the identical `innerHTML`
  assignment — same parse, same children, same `document.body` reference, no
  timing change — so the swap is mechanical and the browser suite is its own
  regression net.
- **Order:** land the helper + conversions *before* extending P5.1's guard over
  `tests/`, or the guard flags the 37 not-yet-converted call sites.

### P5.5 Islands: treat island names and props as untrusted

The island runtime turns a DOM attribute into a dynamic `import()`:
[`getName`](src/islands/runtime.ts#L66) reads `data-island` and
[`hydrate`](src/islands/runtime.ts#L165) hands it to `resolve(name, element)`
([the `options.resolve(name, element)` call is at :192](src/islands/runtime.ts#L192)).
The documented `resolve` interpolates the name into a module path
(`` import(`/islands/${name}.js`) ``), so an attacker-controlled `data-island`
value selects which module loads — and `scan()`ing third-party HTML reaches it
*after* sanitization, because DOMPurify keeps `data-*`. (Same-origin only for
this exact shape; worse with a permissive base. The fix removes the class.)

**The taught resolver is pervasive — sweep all of it.** The interpolated form
appears in **12 places across 7 docs** (`islands.md` ×3, `technical-deep-dive.md`
×4, `recipes.md`, `api.md`, `getting-started.md`, `lifecycle-and-cleanup.md`,
`browser-without-bundler.md`), not the two first noticed. **But one of the 12 is
not a resolver:** `technical-deep-dive.md:994` is a bare illustrative
`` import(`/assets/js/islands/${name}.js`) `` demonstrating the base-path /
subdirectory-hosting problem — *not* a `resolve:` callback. Bolting a validation
regex onto it would muddy a lesson unrelated to security, so **leave it as-is and
add a one-line cross-reference to the trust note.** Real tally: **11 callbacks to
rewrite** = 10 first-party (validate) + 1 fetch-results recipe (allowlist), with
#12 (994) untouched. Two taught forms for the 11:

- **First-party islands (10 SSR resolver snippets) — validate, then interpolate.**
  Names come from your own server markup, so interpolation is safe *if* the name
  is constrained; the validated form avoids training the raw reflex without a
  registry (works with no bundler). (The 11th first-party site,
  `technical-deep-dive.md:994`, is the illustrative base-path `import()` noted
  above — left as-is, not validated.)

  ```js
  resolve: (name) => {
    if (!/^[a-z0-9-]+$/.test(name)) {
      throw new Error(`Invalid island name: ${name}`);
    }
    return import(`/islands/${name}.js`);
  };
  ```

- **Untrusted names (the fetch-results recipe, and anything that `scan()`s HTML
  you did not author) — allowlist.** No string becomes a specifier:

  ```js
  const islands = {
    counter: () => import("/islands/counter.js"),
    "lazy-panel": () => import("/islands/lazy-panel.js"),
  };
  resolve: (name) => {
    const load = islands[name];
    if (!load) throw new Error(`Unknown island: ${name}`); // never undefined
    return load();
  };
  ```

  This mirrors `examples/islands-basic/islands.ts` — reuse the *pattern*, but
  **don't copy it verbatim**: that file uses a `modules` map with Vite-dev
  relative `.ts` imports (`./islands/counter.ts`), whereas docs and `SECURITY.md`
  want runtime `.js` paths (`/islands/counter.js`) as shown above. Structurally
  identical, not byte-identical.
  `resolve` is typed `=> Promise<IslandModuleLike>` and the runtime does
  `'init' in moduleValue`, so it **must throw** (not return `undefined`) for an
  unknown name, or it fails TS / throws a `TypeError` at hydrate. `SECURITY.md`
  shows this as the strongest form; with a bundler,
  `import.meta.glob("/islands/*.js")` generates the same allowlist.

- `data-props` is `JSON.parse` (no code-exec), but it is still attacker-supplied
  *data* an island's `init()` must treat as untrusted.
- **Docs to touch:** the **11 resolver callbacks** → validated form + a one-line
  trust note cross-linking the allowlist (the 12th site — the illustrative
  `technical-deep-dive.md:994` `import()` — stays as-is with only a cross-ref);
  `SECURITY.md` + `docs/islands.md` carry the full allowlist guidance and "strip
  `data-island`/`data-props` from untrusted HTML before `scan()`."
- No library/runtime change — guidance for the consumer-provided `resolve`.
  Rounds out the posture: P5.1–P5.3 close the HTML-sink surface, P5.5 closes the
  island-name surface.

### Verification (P5)

- **The guard script's pattern list is the single source of truth** for the full
  banned set; the *verification* stays light (this is polish, not security
  tooling): plant the common sinks (`innerHTML`/`outerHTML`/`insertAdjacentHTML`)
  plus **one** rare representative (e.g. `setHTMLUnsafe`) in a `src` file, confirm
  the guard fails, then revert. The pattern list still bans every rare class;
  exhaustive per-class fixtures are unnecessary unless this graduates into a
  formal lint rule. (Only if you took **optional** stage 3: repeat once in a real
  `tests/*.test.ts` and confirm the helper stays silent.) `npm run check` green.
- No bare interpolated island `resolve` remains in teaching material — each of
  the **11 resolver callbacks** is the validated (regex-guarded) form or an
  allowlist, **and** any `resolve` shown in a P1 JSDoc `@example` (e.g.
  `createIslandRuntime`'s) uses the same validated/allowlist form. The guard does
  not flag resolvers, so this is an eyeball check, not a gated one. (The 12th site,
  the illustrative `technical-deep-dive.md:994` base-path `import()`, is
  intentionally left interpolated with a cross-ref to the trust note — it is not a
  resolver, so it is exempt from this check.)
- `SECURITY.md` covers the caller-side caveats: `attr`/`prop` by category (P5.2)
  and the untrusted island-name allowlist (P5.5).
- `npm run size` unchanged — P5 adds no runtime code.

---

## Suggested sequence

1. **P1 — convert `signal.ts` first (the dts→JSDoc gate is already satisfied).**
   The go/no-go was **pre-confirmed GO** by a dry-run on 2026-06-07 (see P1's
   "Critical checkpoint"), so there is **no spike to run**: convert
   `src/core/signal.ts` to real Tier-B JSDoc as the first edit and confirm via the
   chunk-grep + optional hover in P1's Final verification. (Re-run the spike
   *recipe* only if the dts toolchain has changed since.)
2. **P5.1 stage 1** — land the source-guard over everything except `docs/`,
   `examples/`, and `tests/` (so: `src/`, root `*.md`, `bench/`, `scripts/`,
   configs — all sink-free today). Wire the **meta-doc denylist
   (`POLISH_PLAN.md`, `AGENTS.md`) into this very first pass** — otherwise
   `git ls-files` lists them and this plan file self-fails the gate
   (`SECURITY.md`/`CONTRIBUTING.md` auto-join when P3 adds them). Add `.claude/`
   to `.gitignore` in the same change. Every later step is guarded as written.
3. **Rest of P1** — convert the remaining files (every `@example` P5-clean;
   stage-1 guard backstops `src/`).
4. **P2 + teaching-material sweep** — one docs commit: the P2 notes, **P5.2**
   Trusted-Types note, **P5.3** sink purge, and **P5.5** resolver sweep; **then
   P5.1 stage 2** widens the guard to `examples/` + `docs/` (now clean).
5. **P3** health files — `SECURITY.md` (P5.2 caveats + P5.5 allowlist) and
   `CONTRIBUTING.md` author clean; the root-md scan already covers them.
6. *(optional)* **P5.4** test-fixture helper + conversions, then **P5.1 stage 3**
   extends the guard over `tests/**`.
7. *(optional)* **P4** non-gating coverage.

End every step with a green `npm run check`.

---

## Master checklist

- [x] P1 dts→JSDoc gate **satisfied** — pre-confirmed GO by a dry-run on
  2026-06-07 (JSDoc reached the exported `signal` in the re-exported chunk). **No
  spike to run, so no teardown/residue to check**; re-run the spike *recipe* only
  if the dts toolchain changes. The real work is the conversion + Final
  verification, tracked by the next two items.
- [ ] P1 all public symbols documented (table above), including the
  `IslandModuleLike` decision (document it; defer the barrel-export question)
- [ ] P1 every `@example` is P5-clean (sanctioned patterns; stage-1 guard
  backstops `src/`)
- [ ] P2.1 update-timing / synchronous-flush note added
- [ ] P2.2 disposed-memo read note added
- [ ] P2.3 one-instance-per-page note added
- [ ] P3 `CONTRIBUTING.md` (incl. Linux `playwright install-deps`), `SECURITY.md`
  (URL-agnostic pending H3), `.editorconfig` added
- [ ] P4 (optional) non-gating coverage script, scope labeled (unit-only vs
  merged) so DOM/islands numbers are not misread
- [ ] P5.1 source-guard (`scripts/check-no-html-sinks.mjs`) enumerated via
  `git ls-files --cached --others --exclude-standard` (skips `dist/`,
  `examples/dist/`, `coverage/`; still sees new-but-uncommitted root docs) and
  staged as a shrinking exclude-list so `check` stays green: stage 1 everything
  except `docs/`/`examples/`/`tests/` (covers `bench/`, `scripts/`, configs)
  before the main P1 conversion pass, stage 2 drops `examples`/`docs` after
  P5.3, stage 3 drops `tests/` optionally (P5.4); end state = everything minus
  the denylist; full set incl. `createContextualFragment`; `.claude/` gitignored
  alongside stage 1
- [ ] P5.2 Trusted-Types-clean note (no HTML *or* script sink) added
  (architecture / deep-dive), cross-linked from `SECURITY.md` (incl. the
  `attr`/`prop` caller-caveat) and getting-started's innerHTML warning
- [ ] P5.3 every sink purged from teaching material — examples/docs use
  `enhance`/`<template>`/`createElement`; fetch recipe uses `DOMPurify.sanitize`
- [ ] P5.4 (optional) test fixtures funnel through one allowlisted
  `tests/browser/helpers.ts` (`setBody`/`setHTML`); 37 call sites converted;
  only that file guard-excluded
- [ ] P5.5 islands: all **11 taught resolver callbacks** → validated form
  (first-party) or allowlist (recipe + untrusted scans); the 12th site
  (`technical-deep-dive.md:994` illustrative base-path `import()`) left as-is with
  a cross-ref; `data-island`/`data-props` treated as untrusted;
  `SECURITY.md`/`docs/islands.md` carry the allowlist guidance
- [ ] Docs-sweep for the plan's own workflow changes — `README.md` command list
  (and any `AGENTS.md` note) updated when P5.1's `check` step and P4's coverage
  scripts land
- [ ] `npm run check` green after each item
- [ ] No behavior, export, or package-boundary changes

---

## Notes

- `SECURITY.md` wording depends on H3 (repo URL); keep it URL-agnostic until that
  is settled.
- This plan intentionally excludes CI and release/publish automation
  (H2, H3, M1, M2, M4).
