# domjuggler — Improvement Plan

Status: **proposed, not yet implemented**. This document is a working plan, not
user docs. It is not published (the package ships only `dist/` + the auto
README/LICENSE/package.json). The full doc content for every change is drafted in
[Appendix A](#appendix-a--drafted-documentation-ready-to-drop-in) (no-bundler
guides + README/getting-started/AGENTS edits) and
[Appendix B](#appendix-b--footgun-documentation-drafts-work-item-3) (footgun
notes), ready to move into place.

## Scope

Agreed work, in priority order:

1. **Package/publish metadata** — fill the missing npm fields. _(important)_
2. **No-bundler browser support** — ship a self-contained, single-file drop-in
   build, plus runnable examples for both the **esm.sh CDN** path and the
   **self-hosted copy-from-dist** path. _(most important; the headline use case)_
3. **Documentation footguns** — write down the behaviors that surprise users.
4. **Size target** — stop the `dom` entry reporting itself over budget by raising
   the advisory target. _(cosmetic)_

Explicitly **out of scope** for now:

- CI pipelines (`.github/workflows`) — not wanted yet. As a consequence,
  `publishConfig.provenance` is **not** added (provenance requires publishing
  from CI).
- Per-layer standalone files (`core`-only / `dom`-only / `islands`-only
  self-contained builds). **Decided: one combined file only.** The full
  single-file bundle is ~4.1 KB gzip, so the savings would be marginal and the
  extra surface is not worth it. Revisit only if a real need appears.
- Changing the reactive model, DOM operators, or any public API signature. None
  of this work changes the public surface; it only adds a second **build** of the
  same surface, metadata, examples, and docs.

---

## Work item 1 — Package/publish metadata

**Problem.** [package.json](package.json) has no `author`, `repository`, `bugs`,
`homepage`, or `publishConfig`. The npm page would have no source/issues/author
links.

**Repo lives in the `domjuggler` GitHub org:**
`git@github.com:domjuggler/domjuggler.git` (assumes the repo keeps the name
`domjuggler` under the org — adjust the slug if it differs). `author` stays the
person (matches the LICENSE copyright holder); the org owns the repository, not
the authorship.

**Change — [package.json](package.json), add:**

```jsonc
"author": "Julian Ćwirko <julian.cwirko@gmail.com>",
"repository": {
  "type": "git",
  "url": "git+https://github.com/domjuggler/domjuggler.git"
},
"bugs": { "url": "https://github.com/domjuggler/domjuggler/issues" },
"homepage": "https://github.com/domjuggler/domjuggler#readme",
"publishConfig": { "access": "public" }
```

Notes:

- `publishConfig.access: "public"` is harmless for an unscoped package and makes
  intent explicit. **No** `provenance` key (needs CI — out of scope).
- Do **not** add `engines.node` — omitting a consumer Node floor is the
  deliberate browser-first decision (the Node floor stays in `devEngines` /
  `.nvmrc`). Leave it alone.
- **Sequencing guard.** These URLs assume the repo already lives at
  `github.com/domjuggler/domjuggler` (confirmed). Land this metadata change
  **with or after** the org/repo move, never before — otherwise the npm
  `repository`, `bugs`, and `homepage` links 404. The local `origin` remote still
  points at the old location until the move happens.

**Verify:** `npm run lint:package` (publint) stays green; `npm pack --dry-run`
still lists only `dist/` + metadata.

**Effort:** ~10 min, no code.

---

## Work item 2 — No-bundler browser support (the core of this plan)

### Goal

A developer on a plain static HTML page can use domjuggler with **zero build
tooling**, two ways:

- **CDN (esm.sh)** — reference esm.sh in a `<script type="module">`. Nothing to
  install, nothing to copy.
- **Self-hosted single file** — copy **one file** out of the package's `dist/`
  into their site and reference it by relative path. No bundler, no CDN, works
  offline.

### Why the current package does not cover self-hosting

The published build is intentionally **code-split** for bundler users:
[dist/core.js](dist/core.js) imports `./untrack-*.js` and `./core-*.js`,
[dist/index.js](dist/index.js) pulls four hashed chunks, etc. To self-host that,
a user must copy **all** the hashed chunk files and keep their relative layout —
not a clean "drop-in." There is no single self-contained file to copy.

### Key finding (validated)

A **single-entry** tsdown build inlines everything into **one file with no
imports**. Verified by building `src/index.ts` alone:

```
dist(standalone)/domjuggler.js   11.5 KB raw   4.1 KB gzip   0 internal imports
```

`src/` has **no dynamic `import()`** anywhere (islands' `resolve` is
user-supplied), so nothing forces a chunk split. The full public API as one
drop-in file is ~4.1 KB gzip — small enough that a single combined file is the
right unit.

### Important distinction: who needs the new build

- **The CDN (esm.sh) path needs NO new build** — esm.sh reads the package's
  `exports` and bundles the chunks itself, so `https://esm.sh/domjuggler@0.1.0`
  will resolve the existing entries once the package is published. This path needs
  only **docs + an example** (and a published version — see "Publish ordering").
- **The self-hosted single-file path needs the new standalone build.** This is the
  file the user copies. This is the only place that requires a build change.

### Publish ordering and the CDN path

The package is **not published yet** (`npm view domjuggler` → E404). `0.1.0` is
the intended **first** publish — deliberately pre-1.0 so breaking changes are
allowed before a 1.0. Two consequences:

- **The CDN demo and its browser check are post-publish.** `esm.sh/domjuggler@…`
  only resolves once `0.1.0` is on npm, so the esm.sh example is built and
  documented now but **verified after the first publish**. The self-hosted
  single-file demo needs no registry, so it carries the pre-publish verification
  (build → copy → serve → open).
- **CDN imports use one specifier, not mixed subpaths.** domjuggler's reactive
  graph is module-global ([src/internal/graph.ts:46](src/internal/graph.ts#L46)),
  and DOM bindings subscribe to it through `effect()`
  ([src/dom/bind.ts:20](src/dom/bind.ts#L20)). Importing `signal` from
  `esm.sh/domjuggler/core` and `text` from `esm.sh/domjuggler/dom` only stays
  reactive if esm.sh serves **one** shared copy of the internal graph. The dist
  already funnels both subpaths through a single shared chunk (`core.js` and the
  `dom` chunk both import `untrack-*.js`), so it is *likely* fine — but to make it
  deterministic, all CDN examples import everything from a **single** specifier
  (`https://esm.sh/domjuggler@0.1.0`), which is one build with one graph instance
  by construction. The self-hosted single file is immune (one inlined file). A
  post-publish manual smoke test confirms a `/core` signal can drive a `/dom`
  binding before we ever document the split-subpath form.

### 2.1 Add a standalone single-file build

**New file — `tsdown.standalone.config.ts`:**

```ts
import { defineConfig } from 'tsdown';

// Self-contained, no-import build for no-bundler browser use. One file with the
// full public API, loadable via <script type="module"> from a CDN or copied
// into a static site. Separate from the default (code-split) build, which is
// optimised for bundler consumers.
const config: ReturnType<typeof defineConfig> = defineConfig({
  entry: { domjuggler: 'src/index.ts' },
  outDir: 'dist/standalone',
  format: ['esm'],
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  clean: true,          // only cleans dist/standalone
  sourcemap: false,
  dts: false,           // JS-only drop-in; types are reused, see note
});

export default config;
```

Output (stable, **unhashed** name so CDN/doc links never change between
releases):

```
dist/standalone/domjuggler.js      ← the drop-in file (the only output)
```

**dts note (decided: `dts: false` — no dedicated standalone `.d.ts`).** A drop-in
browser file is consumed as plain JS (a `<script type="module">` or a CDN
import); nothing on that path reads a `.d.ts`. The `./standalone` export subpath
(2.2) instead **reuses the existing `./dist/index.d.ts`** for its `types`
condition — the standalone file exports the identical surface to the root entry,
so `index.d.ts` already describes it exactly. Verified non-breaking: with this
wiring `publint` reports "All good!" and `attw --profile esm-only` exits 0, so the
rare TS consumer of `domjuggler/standalone` gets correct types at zero extra
build cost and no redundant artifact.

**Update — [package.json](package.json) scripts** so `build` produces both:

```jsonc
"build": "npm run build:bundler && npm run build:standalone",
"build:bundler": "tsdown",
"build:standalone": "tsdown --config tsdown.standalone.config.ts",
```

Order matters: `build:bundler` runs first (its `clean: true` wipes all of
`dist/`), then `build:standalone` writes `dist/standalone/`. `dev` /
`examples:*` scripts are unchanged.

**Update — [tsconfig.json](tsconfig.json)** `include`: add
`"tsdown.standalone.config.ts"` so the new config is type-checked like
`tsdown.config.ts`.

### 2.2 Expose a clean export specifier (decided: add it)

Add a subpath so esm.sh / import-map users get a tidy specifier (the copied-file
path does not need this — it references the physical file):

```jsonc
"./standalone": {
  "types": "./dist/index.d.ts",
  "import": "./dist/standalone/domjuggler.js"
}
```

The `types` condition **reuses the root entry's `./dist/index.d.ts`** (no
dedicated standalone `.d.ts` — see the dts note in 2.1). Then
`https://esm.sh/domjuggler/standalone` resolves to the one-file build, and
`esm.sh/domjuggler/core` keeps working too.

**Non-breaking — verified.** This is additive; it does not touch `.`, `./core`,
`./dom`, `./islands`, or `./package.json`, so existing consumers are unaffected.
Tested against a copy of the real `dist/` plus the standalone build:

- `publint` → "All good!"
- `attw --pack . --profile esm-only` → exit 0.

(Shipping the subpath with **no** `types` condition also passed both gates, but
reusing `index.d.ts` is strictly better: it costs nothing and avoids an
implicit-any for TS consumers of the `domjuggler/standalone` specifier. Drop the
`types` condition only if zero type coupling is preferred.) Re-run
`npm run lint:package` and `npm run lint:types` after wiring to confirm on the
real build.

### 2.3 Wire the standalone file into the release checks

- **[scripts/check-pack.mjs](scripts/check-pack.mjs)** — add
  `dist/standalone/domjuggler.js` to `REQUIRED_DIST` so a publish fails if the
  drop-in file is missing. (No `.d.ts` to require — the standalone build is
  JS-only.) The existing allow-list already permits anything under `dist/`, so no
  allow-list change is needed.
- **[scripts/size.mjs](scripts/size.mjs)** — add a row for the standalone file
  (its closure is just itself) so the size report shows the drop-in payload.
- **Built-package export smoke (new) — `scripts/check-standalone.mjs`.** The
  existing [tests/unit/exports.test.ts](tests/unit/exports.test.ts) imports
  `src/`, so it cannot catch a broken `./standalone` subpath or a missing/renamed
  built file. Add a small script that, after `build`, dynamically imports the
  **package self-reference** `await import('domjuggler/standalone')` and asserts
  the 18 expected export names are present and callable. The self-reference
  resolves **through `package.json` `exports`**, so it fails if the subpath is
  missing or miswired (`ERR_PACKAGE_PATH_NOT_EXPORTED`) *and* if the mapped file
  is absent — not just validating the physical file. (Node self-references the
  package by its own `name` + `exports`, so no install is needed; module eval
  touches no DOM, so it runs in Node.) Optionally also self-import `domjuggler`
  (root) to catch a broken main entry, and fall back to importing the resolved
  physical path for a clearer message when the wiring itself is the fault. Wire it
  into the `check` chain after `build`, guarding the package-shape change end to
  end.
- **[package.json](package.json)** `files` is `["dist"]`, so `dist/standalone/`
  ships automatically. No change.

### 2.4 Examples (both paths, runnable)

Two **plain static HTML** demos that exercise the **real published artifact**,
grouped under `examples/no-bundler/` and kept deliberately separate from the Vite
examples (which alias bare specifiers to `src/` for live-reload dev). They use
inline `<script type="module">` with plain JS, so they stay out of
`typecheck:examples` and `examples:build`.

**They must be served over HTTP — `file://` does not work.** A
`<script type="module">` that imports `./vendor/domjuggler.js` is blocked by the
browser's module CORS rules when the page is opened as a local file, so a
double-click won't run the demo. Ship a tiny zero-dependency static server (below)
so launching is one command.

Layout:

```
examples/no-bundler/
├── index.html                 ← landing page linking to both demos
├── cdn-esm-sh/index.html      ← CDN demo (post-publish)
└── static-dropin/
    ├── index.html             ← self-hosted demo (works pre-publish)
    └── vendor/domjuggler.js   ← copied from dist/standalone (gitignored)
```

**New — `examples/no-bundler/cdn-esm-sh/index.html`** (CDN, zero install,
**post-publish**):

```html
<!doctype html>
<main data-counter>
  <p>Count: <span data-count>0</span></p>
  <button type="button" data-increment>+1</button>
</main>
<script type="module">
  // One specifier → one shared reactive-graph instance (see "Publish ordering").
  import { signal, enhance, on, text } from "https://esm.sh/domjuggler@0.1.0";

  const [count, setCount] = signal(0);
  enhance(document.querySelector("[data-counter]"), (root) => {
    text(root.querySelector("[data-count]"), count);
    on(root.querySelector("[data-increment]"), "click",
      () => setCount((n) => n + 1));
  });
</script>
```

This resolves only once `0.1.0` is published (esm.sh pulls from npm), so it is
verified post-publish.

**New — `examples/no-bundler/static-dropin/index.html`** (self-hosted, copied
file, works pre-publish):

```html
<!doctype html>
<main data-counter>
  <p>Count: <span data-count>0</span></p>
  <button type="button" data-increment>+1</button>
</main>
<script type="module">
  import { signal, enhance, on, text } from "./vendor/domjuggler.js";

  const [count, setCount] = signal(0);
  enhance(document.querySelector("[data-counter]"), (root) => {
    text(root.querySelector("[data-count]"), count);
    on(root.querySelector("[data-increment]"), "click",
      () => setCount((n) => n + 1));
  });
</script>
```

The whole API comes from the one self-contained `vendor/domjuggler.js`.

**The copied file** (`examples/no-bundler/static-dropin/vendor/domjuggler.js`) is
generated build output, **not committed** (consistent with `examples/dist`
hygiene). Wiring:

- gitignore it — add `examples/no-bundler/static-dropin/vendor/` to
  [.gitignore](.gitignore).
- **`scripts/sync-dropin-example.mjs`** copies `dist/standalone/domjuggler.js` →
  the demo's `vendor/`. Exposed as `"examples:dropin:sync"`. This is a
  **required** step for the demo, not optional.
- **`scripts/serve-examples-static.mjs`** — a small `node:http` static server (no
  new dependency) that serves `examples/no-bundler/` with correct MIME types
  (`.js` → `text/javascript`, `.html` → `text/html`) and a directory index.
  Exposed as `"examples:static"`. Needed because `file://` cannot load ESM
  relative imports.

New npm scripts:

```jsonc
"examples:dropin:sync": "node scripts/sync-dropin-example.mjs",
"examples:static": "node scripts/serve-examples-static.mjs"
```

Run flow (documented in each demo's `README.md` and the landing page):

```bash
npm run build                # produces dist/standalone/domjuggler.js
npm run examples:dropin:sync # copies it into the demo's vendor/
npm run examples:static      # serves examples/no-bundler/ over HTTP
# open http://localhost:<port>/static-dropin/  (and /cdn-esm-sh/ after publish)
```

**Discoverability (decided).** Keep the demos out of `examples:build` (they must
load the real artifact, not the `src`-aliased Vite build), but add a "No-bundler
demos" link from [examples/index.html](examples/index.html) to the demos so they
are findable. The href is **relative to the examples root** — `no-bundler/`, not
`examples/no-bundler/`. `scripts/*.mjs` are covered by `typecheck:scripts`.

### 2.5 Docs for the no-bundler story

The current docs only **mention** import maps in passing and oversell the
no-bundler story. **The full content for the new page and the primary edits is
drafted in [Appendix A](#appendix-a--drafted-documentation-ready-to-drop-in);
implementing is mostly moving those drafts into place.**

**New page** — `docs/browser-without-bundler.md` (full draft in A.1): CDN (single
esm.sh specifier), self-hosted single file, and import-map sections, plus
islands-without-a-bundler and caveats.

**Primary edits** (drafts in A.2–A.5):

- **[README.md](README.md)** — rewrite the "Install" and "Public entry points"
  no-bundler wording to link the new page and show the single-URL CDN one-liner.
- **[docs/getting-started.md](docs/getting-started.md)** — add a "Use without a
  bundler" section linking the new page.
- **[docs/README.md](docs/README.md)** — add the new page to the index.
- **[AGENTS.md](AGENTS.md)** — under "What the Package Contains", note the
  standalone artifact (same public surface, not a new API layer).

**Stale-phrase sweep** (the AGENTS docs rule requires grepping *all* `.md`; these
go stale when this work lands — drafts in A.6):

- **[README.md:139](README.md#L139)** — the Notes bullet "consumers load it
  directly, no bundler required" → reword to point at the new guide and the two
  concrete paths (CDN / copied file).
- **[AGENTS.md:70](AGENTS.md#L70)** and
  **[docs/technical-deep-dive.md:417](docs/technical-deep-dive.md#L417)** —
  "seven runnable examples" → "seven Vite examples plus two static no-bundler
  demos."
- **[docs/technical-deep-dive.md:963](docs/technical-deep-dive.md#L963)** — the
  "copy the built `domjuggler/dist` files … import them by path" workflow predates
  the standalone build; update it to copy the single
  `dist/standalone/domjuggler.js`, and refresh the "once published" section.
- **[docs/architecture.md:29](docs/architecture.md#L29)** — the public-modules
  list omits the standalone; add `domjuggler/standalone` with a one-line note that
  it is the no-bundler artifact (same surface, not a new layer).
- Re-grep `no bundler`, `seven`, `load it directly`, and `dist` across all `.md`
  after editing to catch anything missed.

### 2.6 Verification for work item 2

- `npm run build` produces `dist/standalone/domjuggler.js` containing **no**
  static imports or dynamic `import()` — check precisely, e.g.
  `rg '\bfrom\b|\bimport\s*\(' dist/standalone/domjuggler.js` returns nothing
  (a bare `grep import` false-positives). No standalone `.d.ts` is emitted.
- `npm run check:pack` passes with `dist/standalone/domjuggler.js` in
  `REQUIRED_DIST`.
- `npm run lint:package` (publint) and `npm run lint:types` (attw esm-only) stay
  green with the new `./standalone` subpath.
- `scripts/check-standalone.mjs` self-imports `domjuggler/standalone` (through
  `package.json` `exports`) and asserts the 18 export names — failing on a missing
  or miswired subpath, not just a missing file.
- **Pre-publish:** `npm run build && npm run examples:dropin:sync &&
  npm run examples:static`, then open `http://localhost:<port>/static-dropin/` and
  confirm the counter reacts. (`file://` will not load the module.)
- **Post-publish:** open `…/cdn-esm-sh/` and confirm the esm.sh demo reacts —
  verifies the single-specifier CDN path end to end.
- `npm run size` shows the standalone row (~4.1 KB gzip).

---

## Work item 3 — Documentation footguns

No code changes (these are intentional behaviors); document them so users are not
surprised.

1. **A throwing effect body disposes the effect permanently.**
   In [src/internal/graph.ts:284-289](src/internal/graph.ts#L284-L289) a throw
   tears the effect's owner down (finalizer sets `state = 'disposed'`), so it
   never re-runs. Because every DOM binding routes through `effect` via
   [src/dom/bind.ts:20-26](src/dom/bind.ts#L20-L26), a single transient throw in
   a binding accessor kills that binding for good (e.g.
   `text(n, () => data().name)` while `data()` is briefly `null`). Document in
   [docs/core.md](docs/core.md) and cross-link from
   [docs/lifecycle-and-cleanup.md](docs/lifecycle-and-cleanup.md): guard inside
   the computation (`() => data()?.name ?? ""`) rather than letting it throw.

2. **`attr()` and ARIA "false".** [src/dom/attr.ts:15-18](src/dom/attr.ts#L15-L18)
   removes the attribute on `false`, but ARIA states need the literal string
   `"false"` (`aria-hidden`, `aria-expanded`, `aria-checked`). Document in
   [docs/dom.md](docs/dom.md) (attr section) and [docs/api.md](docs/api.md): for
   ARIA states pass a string, e.g. `() => String(open())`. (Getting-started
   already models this; just make the rule explicit.)

3. **String `style()` allocates a scratch element per update.**
   [src/dom/style.ts:58-70](src/dom/style.ts#L58-L70) creates a `<div>` on every
   recompute to parse CSS text. Note in [docs/dom.md](docs/dom.md): for
   frequently-changing styles prefer the object form, which skips the parse.

4. **`text()` replaces all children.**
   [src/dom/text.ts:7-11](src/dom/text.ts#L7-L11) sets `textContent`, wiping any
   child elements. Worth one sentence in [docs/dom.md](docs/dom.md) given the
   enhance-first, preserve-existing-HTML framing.

Follow the repo's docs rule (AGENTS.md): grep all `.md` for stale phrasing and
keep API guides consistent, not just the one file touched.

---

## Work item 4 — Size target (cosmetic)

The `dom` entry reports `OVER 3.00 KB (advisory)` at 3.41 KB gzip. Raise the
advisory target so the report is clean.

**Change — [scripts/size.mjs:31](scripts/size.mjs#L31):** bump
`{ name: 'domjuggler/dom', file: 'dom.js', target: 3 * 1024 }` to
`target: 4 * 1024`. The `domjuggler/standalone` row added in 2.3 (full bundle,
~4.1 KB gzip) has no formal target. Targets are advisory and never gate, so this
is report-only.

---

## Suggested execution order

1. **Work item 1** (metadata) — fast, isolated, no build impact.
2. **Work item 2.1–2.3** (standalone build + checks) — the foundational artifact.
3. **Work item 2.4–2.5** (examples + docs) — depends on the build existing.
4. **Work item 3** (footgun docs) — independent; can land anytime.
5. **Work item 4** (size target) — trivial; fold in with item 2.3.

## Full gate after the work

`npm run check` (build → lint → typecheck lib/examples/scripts → full
Chromium+Firefox+WebKit tests → publint → attw → check:pack). Then confirm the
real artifact loads in a browser: **pre-publish**, open `static-dropin` (after
`build` + `examples:dropin:sync` + `examples:static`); **post-publish**, open
`cdn-esm-sh` to verify the single-specifier esm.sh path.

## Decisions (resolved)

1. **One combined drop-in file** — ✅ decided. No per-layer standalone files.
2. **`./standalone` export subpath** — ✅ add it, conditional on the non-breaking
   check in 2.2 (publint + attw stay green). Additive only.
3. **Standalone types** — ✅ `dts: false` (JS-only drop-in). No dedicated
   standalone `.d.ts`; the `./standalone` subpath reuses `./dist/index.d.ts` for
   its `types` condition (verified green with publint + attw).
4. **`static-dropin` `vendor/` file** — ✅ generate + gitignore (not committed),
   synced by `examples:dropin:sync` and served by `examples:static`.
5. **No-bundler demos in the workflow** — ✅ grouped under `examples/no-bundler/`,
   linked from `examples/index.html`, kept out of `examples:build`; served over
   HTTP via `examples:static` (`file://` cannot load ESM imports).
6. **First publish** — ✅ `0.1.0` is the first publish, intentionally pre-1.0
   (breaking changes allowed before 1.0). The CDN demo/checks are post-publish;
   the metadata change lands with/after the `domjuggler/domjuggler` repo move.

---

# Appendix A — Drafted documentation (ready to drop in)

This appendix stages the **actual doc content** for every change above, so the
prose is reviewed and locked before implementation. Each block below is a
finished draft; implementing the plan is mostly "move these into place + update
links." The drafts assume the standalone file is published as
`dist/standalone/domjuggler.js` and reachable as the `domjuggler/standalone`
specifier.

> The full-file drafts are wrapped in four-backtick fences so their inner
> code blocks survive verbatim copy-paste.

## A.1 New page — `docs/browser-without-bundler.md`

````markdown
# Browser Without a Bundler

domjuggler is ESM-only and ships ready to run in modern browsers, so you can use
it on a plain static HTML page with **no build step**. There are three ways to
load it; pick by how you want to source the code.

| Path | You write | Best for |
| --- | --- | --- |
| **CDN (esm.sh)** | `import … from "https://esm.sh/domjuggler@0.1.0"` | prototypes, demos, quickest start (after publish) |
| **Self-hosted single file** | `import … from "./vendor/domjuggler.js"` | production static sites; works offline, no third party at runtime |
| **Import map** | `import … from "domjuggler"` + a map | self-hosting while keeping bare `"domjuggler"` specifiers |

All three load the **same public API**. The self-hosted and import-map paths use
one file — `domjuggler.js` — that contains the entire surface
(`signal`, `memo`, `effect`, `batch`, `root`, `onCleanup`, `untrack`, `attr`,
`classList`, `style`, `prop`, `text`, `on`, `enhance`, `mount`, `when`, `each`,
`createIslandRuntime`). It is about 4 KB gzipped.

## 1. CDN (esm.sh)

Nothing to install or copy. Import everything you need from a **single** esm.sh
specifier:

```html
<main data-counter>
  <p>Count: <span data-count>0</span></p>
  <button type="button" data-increment>+1</button>
</main>

<script type="module">
  import { signal, enhance, on, text } from "https://esm.sh/domjuggler@0.1.0";

  const [count, setCount] = signal(0);

  enhance(document.querySelector("[data-counter]"), (root) => {
    text(root.querySelector("[data-count]"), count);
    on(root.querySelector("[data-increment]"), "click", () =>
      setCount((n) => n + 1),
    );
  });
</script>
```

Notes:

- **Pin a version** (`domjuggler@0.1.0`). Without a version esm.sh serves the
  latest, which can change under you.
- **Import from one specifier.** Pulling `signal` from `…/domjuggler/core` and
  `text` from `…/domjuggler/dom` only stays reactive if the CDN serves a single
  shared copy of domjuggler's internal reactive graph. Importing everything from
  `…/domjuggler@0.1.0` guarantees one instance; the subpaths (`/core`, `/dom`,
  `/islands`) are there for bundler users.
- esm.sh re-bundles from npm, so this resolves only **after** the package is
  published, and a network request is required at load time.

## 2. Self-hosted single file (recommended for production)

Copy one file into your site and import it by path. No bundler, no CDN, works
offline.

**Get the file** from a versioned install or a CDN download:

```bash
# From an npm install:
npm install domjuggler
cp node_modules/domjuggler/dist/standalone/domjuggler.js  vendor/domjuggler.js

# …or download a pinned copy once (no install):
curl -o vendor/domjuggler.js https://unpkg.com/domjuggler@0.1.0/dist/standalone/domjuggler.js
```

**Use it** — the whole API comes from this one file:

```html
<main data-counter>
  <p>Count: <span data-count>0</span></p>
  <button type="button" data-increment>+1</button>
</main>

<script type="module">
  import { signal, enhance, on, text } from "./vendor/domjuggler.js";

  const [count, setCount] = signal(0);

  enhance(document.querySelector("[data-counter]"), (root) => {
    text(root.querySelector("[data-count]"), count);
    on(root.querySelector("[data-increment]"), "click", () =>
      setCount((n) => n + 1),
    );
  });
</script>
```

Notes:

- `domjuggler.js` has **no internal imports**, so the single file is everything
  you need to copy.
- Commit the vendored file to your project so the version is pinned and the site
  builds reproducibly. Re-copy it when you upgrade domjuggler.

## 3. Import map (keep bare specifiers)

If you prefer to write `import … from "domjuggler"` (for example to share code
with a future bundler setup), self-host the single file and map the specifiers to
it. Because the one file exports the full surface, every subpath maps to the same
file:

```html
<script type="importmap">
  {
    "imports": {
      "domjuggler": "/vendor/domjuggler.js",
      "domjuggler/core": "/vendor/domjuggler.js",
      "domjuggler/dom": "/vendor/domjuggler.js",
      "domjuggler/islands": "/vendor/domjuggler.js"
    }
  }
</script>

<script type="module">
  import { signal } from "domjuggler/core";
  import { enhance, on, text } from "domjuggler/dom";
  // …
</script>
```

The import map must appear before the first module script that uses a mapped
specifier.

## Islands without a bundler

The islands runtime loads island modules through the `resolve` you provide, so on
a static site point it at URLs:

```html
<div data-island="counter" data-client="visible" data-props='{"start":10}'>
  <p>Loading…</p>
</div>

<script type="module">
  import { createIslandRuntime } from "./vendor/domjuggler.js";

  const runtime = createIslandRuntime({
    resolve: (name) => import(`/islands/${name}.js`),
  });

  runtime.start(document);
</script>
```

Each island module imports domjuggler the same way — by relative path to the
vendored file, or via the import map:

```js
// /islands/counter.js
import { signal } from "/vendor/domjuggler.js";
import { mount, on, text } from "/vendor/domjuggler.js";

export function init(element, props) {
  const [count, setCount] = signal(props.start ?? 0);

  return mount(element, (scope) => {
    scope.innerHTML = `<button type="button">Count: <span></span></button>`;
    const button = scope.querySelector("button");
    const label = scope.querySelector("span");
    if (!button || !label) return;

    text(label, count);
    on(button, "click", () => setCount((n) => n + 1));
  });
}
```

## Requirements and caveats

- **Modern browsers only.** The build targets ES2022; it does not support legacy
  engines and ships no polyfills.
- **ESM only.** Load it from `<script type="module">`. Module scripts are
  deferred by default, so the DOM is parsed before your code runs.
- **Serve over HTTP(S), not `file://`.** ES modules are subject to CORS, so open
  the page through a static server (`npx serve`, `python3 -m http.server`, or any
  host), not by double-clicking the file.
- **Bare `"domjuggler"` needs a CDN or an import map.** A copied file is
  referenced by path; the browser cannot resolve the bare specifier on its own.
- **Pin versions on CDNs** so a remote change cannot alter your page.

## See also

- [Getting Started](./getting-started.md)
- [DOM Guide](./dom.md)
- [Islands](./islands.md)
````

## A.2 `README.md` edits

**Replace** the current "Install" paragraph:

> ESM-only, ships minified, and needs no bundler — modern browsers can load it
> directly.

**with:**

````markdown
ESM-only and ships minified. Use it with a bundler, straight from a CDN, or by
copying a single file into a static site — see
[Browser without a bundler](./docs/browser-without-bundler.md).

```html
<!-- No install, no bundler — load it from a CDN (after publish): -->
<script type="module">
  import { signal, enhance, on, text } from "https://esm.sh/domjuggler@0.1.0";
</script>
```
````

**Replace** the "Public entry points" trailing note:

> For browser modules loaded without a bundler, import by built path or use an
> import map — the browser cannot resolve the bare `"domjuggler"` specifier on its
> own.

**with:**

````markdown
Loading without a bundler? The browser cannot resolve the bare `"domjuggler"`
specifier on its own. Use a CDN (`https://esm.sh/domjuggler@0.1.0`), copy the
single-file build (`dist/standalone/domjuggler.js`) into your site, or set up an
import map — all three are covered in
[Browser without a bundler](./docs/browser-without-bundler.md).
````

Also add the new page to the README "Docs" list:

````markdown
- [Browser without a bundler](./docs/browser-without-bundler.md)
````

## A.3 `docs/getting-started.md` addition

Insert after the "Install And Import" section (after the bare-specifier note at
line ~32):

````markdown
## Use Without A Bundler

domjuggler runs on a plain static HTML page with no build step. Load it from a
CDN:

```html
<script type="module">
  import { signal, enhance, on, text } from "https://esm.sh/domjuggler@0.1.0";
</script>
```

…or copy the single-file build (`dist/standalone/domjuggler.js`) into your site
and import everything from it:

```html
<script type="module">
  import { signal, enhance, on, text } from "./vendor/domjuggler.js";
</script>
```

The [Browser without a bundler](./browser-without-bundler.md) guide covers the
CDN, copied-file, and import-map paths in full, plus islands without a bundler.
````

## A.4 `docs/README.md` index line

Add to the docs index (in the appropriate group, near Getting Started):

````markdown
- [Browser without a bundler](./browser-without-bundler.md) — CDN, single-file
  drop-in, and import-map loading with no build step
````

## A.5 `AGENTS.md` note

Under "What the Package Contains", add a bullet:

````markdown
- a second, self-contained build for no-bundler browser use
  (`dist/standalone/domjuggler.js`, built by `tsdown.standalone.config.ts`):
  the **same public surface** as the `domjuggler` root entry inlined into one
  import-free file, reachable as the `domjuggler/standalone` specifier. It is a
  packaging artifact, not a new API layer — do not add exports that exist only in
  the standalone build.
````

Also update the example count in the same file (see A.6).

## A.6 Stale-phrase sweep edits

Small reword edits (not new pages) that keep existing docs accurate once this work
lands. Verified present today at the cited lines.

**[README.md](README.md) Notes bullet** — replace:

> - The package is ESM-only by design and ships minified; consumers load it
>   directly, no bundler required.

with:

````markdown
- The package is ESM-only by design and ships minified. Consumers use it with a
  bundler, from a CDN, or by copying one self-contained file — see
  [Browser without a bundler](./docs/browser-without-bundler.md).
````

**[AGENTS.md:70](AGENTS.md#L70) + [docs/technical-deep-dive.md:417](docs/technical-deep-dive.md#L417)
"seven examples"** — both say "seven runnable examples." Reword to:

````markdown
seven Vite examples under `examples/` plus two static no-bundler demos under
`examples/no-bundler/` (`cdn-esm-sh`, `static-dropin`)
````

**[docs/technical-deep-dive.md:963](docs/technical-deep-dive.md#L963) "copy dist
files" workflow** — the current option reads:

> 2. Copy the built `domjuggler/dist` files into your generator's `assets` tree
>    and import them by path.

Update to the single-file form:

````markdown
2. Copy the single self-contained build
   `domjuggler/dist/standalone/domjuggler.js` into your generator's `assets`
   tree and import it by path — one file, no chunk layout to preserve. See
   [Browser without a bundler](./browser-without-bundler.md).
````

**[docs/architecture.md:29](docs/architecture.md#L29) public-modules list** —
after the `domjuggler/islands` entry, add:

````markdown
- `domjuggler/standalone` — the no-bundler single-file artifact; the same public
  surface as `domjuggler`, not a separate API layer
````

---

# Appendix B — Footgun documentation drafts (work item 3)

Ready-to-insert prose for the four documented behaviors. Place each under the
matching API section and keep wording consistent across `docs/api.md`,
`docs/dom.md`, and `docs/core.md` per the AGENTS.md docs rule.

## B.1 Throwing effect bodies — `docs/core.md` (effect section) + cross-link from `docs/lifecycle-and-cleanup.md`

````markdown
### Effects that throw are disposed

If an `effect()` body throws, the effect is torn down: its scope is disposed and
it does **not** run again. The error still propagates to whoever triggered the
run (the initial `effect()` call, or the `signal` write that scheduled it).

Every reactive DOM binding (`text`, `attr`, `prop`, `classList`, `style`) runs
inside an effect, so a binding whose accessor throws stops updating permanently —
even after the underlying data recovers. Guard inside the computation instead of
letting it throw:

```js
// Fragile: one null value disposes the binding for good.
text(label, () => data().name);

// Robust: the accessor never throws, so the binding keeps updating.
text(label, () => data()?.name ?? "");
```
````

## B.2 `attr()` and ARIA states — `docs/dom.md` (attr) + `docs/api.md`

````markdown
`attr()` removes the attribute when the resolved value is `false`, `null`, or
`undefined`, which is what you want for boolean attributes like `disabled`. ARIA
states are different: `aria-hidden`, `aria-expanded`, `aria-checked`, and friends
treat the string `"false"` as a meaningful value, so passing the boolean `false`
removes the state instead of setting it. Pass a string for ARIA states:

```js
// Removes aria-expanded when closed (usually not what you want):
attr(button, "aria-expanded", () => open());

// Sets aria-expanded="true" / "false":
attr(button, "aria-expanded", () => String(open()));
```
````

## B.3 String `style()` cost — `docs/dom.md` (style)

````markdown
String style values are parsed as CSS declarations on every update, which
allocates a throwaway element to do the parsing. For styles that change often,
prefer the object form — it is applied property-by-property with no parse step:

```js
// Re-parses the CSS string on every change:
style(panel, () => `opacity: ${open() ? 1 : 0}`);

// No parse; updates only the named properties:
style(panel, () => ({ opacity: open() ? 1 : 0 }));
```
````

## B.4 `text()` replaces children — `docs/dom.md` (text)

````markdown
`text()` sets the node's text content, replacing **all** existing child nodes
with a single text node. In an enhance-first page this means `text(el, …)` on an
element that contains child elements removes them. Target a dedicated text holder
(for example a `<span>`) when the surrounding markup must be preserved.
````
