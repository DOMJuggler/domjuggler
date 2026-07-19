# domjuggler Codebase Review

Review date: 2026-07-19

Status updated: 2026-07-19

## Implementation Status

The eight original recommended priorities are complete. The review itself
remains open until the required completion backlog below reaches 23/23. The
completed work has passed unit tests, the Chromium/Firefox/WebKit browser
matrix, library and example type-checks, lint, the HTML/script-sink guard, and a
production build of all Vite examples.

### Completed

- [x] Corrected the JSON seed handoff guidance, added runtime seed validation,
  changed default island props to `unknown`, and updated canonical island
  snippets to validate props and explain context-aware attribute escaping.
- [x] Replaced the queue-width update guard with a per-effect run limit and
  added a regression covering 1,001 independent effects across repeated
  writes.
- [x] Added `IslandModuleLike` to the islands public-surface documentation and
  restored the live island example's prop validation in its README.
- [x] Made `each()` row rendering transactional, deferred mixed-list removals
  until new rows render successfully, and rolled back initial `when()` /
  `each()` scopes and anchors on failure.
- [x] Documented the synchronous ownership and dependency-tracking contract,
  rejected direct async ownership callbacks in TypeScript, and added runtime
  PromiseLike guards with cleanup-safe failure behavior.
- [x] Made island cleanup handles generation-aware and serialized replacement
  hydration behind stale asynchronous init cleanup.
- [x] Disposed effects consistently when an upstream memo throws during
  dependency checking, while preserving direct memo retry behavior.
- [x] Added a runnable hybrid-navigation example with a persistent server shell,
  route teardown, History API transitions, and owned async cancellation.
- [x] Added GitHub Actions CI and made the full gate build and browser-smoke all
  Vite examples plus the copied standalone demo.

### Review Completion Tracker

**Review status: in progress.** The eight original priorities are complete,
but this review reaches 100% only when every completion-backlog item below is
checked.

- Original priority track: **8/8 complete (100%)**
- Supporting completed documentation repair: **1/1 complete (100%)**
- Completion backlog: **0/23 complete (0%)**
- Overall tracked review work: **9/32 complete (28%)**

No item in this backlog is merely informational. A policy task counts as
complete only after the chosen policy is documented and the related workflow
or explicit non-gating decision is reflected consistently in the repository.

#### Runtime and API

- [ ] **RUNTIME-01:** Keep direct functions as reactive accessors in `prop()`;
  document and test `() => handler` as the function-valued property convention,
  and align the public types and JSDoc without adding another API.
- [ ] **RUNTIME-02:** Preserve CSS declaration priority, including
  `!important`, when parsing and reactively reapplying string styles.
- [ ] **RUNTIME-03:** Validate island activation strategies. A missing
  `data-client` keeps the documented `load` default; a recognized value activates
  normally; a present-but-empty or unknown value reports through `onError` and
  leaves the island inactive. Regression-test all three cases.
- [ ] **RUNTIME-04:** Document and regression-test the exact fallback behavior
  for unavailable `requestIdleCallback`, `IntersectionObserver`, and missing
  media queries.
- [ ] **RUNTIME-05:** Remove quadratic owner-array detachment when clearing
  large keyed lists. Gate correctness and deterministic operation-count or
  structural complexity assertions; keep timing evidence in `bench/`.
- [ ] **RUNTIME-06:** Document safe ownership for dynamically created
  standalone memos and when they must live inside an owner boundary.

#### Examples and teaching coverage

- [ ] **EXAMPLE-01:** Make `islands-basic` enhance useful server-rendered
  fallback content instead of mounting only into empty placeholders.
- [ ] **EXAMPLE-02:** Add `AbortController`, owner cleanup, and stale-result
  protection to `async-data`.
- [ ] **EXAMPLE-03:** Audit and correct dynamic-output accessibility across
  examples, including live/status semantics, `aria-busy`, and input hints.
- [ ] **EXAMPLE-04:** Make Vite example navigation work when deployed below a
  path prefix.
- [ ] **EXAMPLE-05:** Extend `islands-basic` with runnable `idle` and `media`
  activation demonstrations as part of one consolidated lifecycle surface.
- [ ] **EXAMPLE-06:** Extend the same `islands-basic` lifecycle surface with
  retry, explicit disposal, and visible error handling instead of adding a new
  example page.

  **Sequence:** EXAMPLE-01, EXAMPLE-05, and EXAMPLE-06 are one ordered
  `islands-basic` workstream. Complete the enhance-first fallback in EXAMPLE-01
  first, then layer EXAMPLE-05 and EXAMPLE-06 onto that reworked page.
- [ ] **EXAMPLE-07:** Extend `hybrid-navigation` to demonstrate fragment or
  island disposal during partial navigation.
- [ ] **EXAMPLE-08:** Extend `hybrid-navigation` to demonstrate recovery from
  render and effect failures.

#### Documentation

- [ ] **DOC-01:** Add `domjuggler/standalone` to every complete-looking public
  entry-point list.
- [ ] **DOC-02:** Replace categorical crawlability claims with the accurate
  initial-HTML and crawler-reliability distinction.
- [ ] **DOC-03:** Describe the `load` island strategy as queued activation
  after `start()` or `scan()`, not immediate page-load hydration.
- [ ] **DOC-04:** Correct empty-text documentation to match the browser
  behavior: assigning an empty string leaves no child text node.

#### Tooling and release policy

- [ ] **TOOL-01:** Add type-checking coverage for inline no-bundler scripts.
- [ ] **TOOL-02:** Add local Markdown link and heading-anchor validation to the
  main gate.
- [ ] **TOOL-03:** Define a minimum opt-in scope for semantic documentation
  snippet validation, then implement it for explicitly marked supported fences.
- [ ] **TOOL-04:** Decide and document whether size and benchmark reports
  remain advisory or gain regression budgets; implement the chosen policy.
- [ ] **TOOL-05:** Decide and document whether coverage remains optional or
  gains a minimum threshold; implement the chosen policy.

## Executive Verdict

The project is strongly aligned with its intended purpose: static and
server-rendered enhancement is genuinely the primary design, while islands and
small SPA or hybrid applications are credible secondary paths.

domjuggler is an excellent pre-1.0 foundation. The confirmed runtime defects
identified by the original priority track are fixed and regression-covered.
The remaining API, performance, documentation, accessibility, example, and
operational work is now required by the completion tracker above.

This review covered:

- all code under `src/`, including the reactive graph, owner tree, DOM helpers,
  regions, and islands runtime;
- all unit, browser, and leak tests;
- all 29 Markdown documents and public JSDoc;
- all eight Vite examples and both no-bundler examples;
- package exports, builds, scripts, benchmarks, security tooling, and release
  checks.

## What Is Working Well

### Product direction

- The product positioning is clear and honest: `enhance()` and islands first,
  `mount()` and SPA-style rendering second, with no router or full-framework
  claim.
- The package directly addresses static sites through progressive enhancement,
  multiple independent entry modules, deferred islands, and a self-hosted
  no-bundler artifact.
- The SPA claim is appropriately described as secondary rather than presented
  as feature parity with a full application framework.

### Architecture

- Package boundaries are clean: DOM-agnostic core, enhancement-first DOM layer,
  and host-neutral islands.
- Public exports are curated manually; graph, owner, scheduling, scanning, and
  prop-parsing internals remain private.
- `enhance()` preserves existing HTML, while `mount()` explicitly owns and
  clears client-rendered regions.
- `when()` and `each()` own precise slices between comment anchors rather than
  rerendering or replacing their parent.
- The runtime avoids VDOM, JSX, compilers, framework-specific adapters, and
  HTML-string rendering.

### Reactive and lifecycle design

- The normal reactive paths are carefully designed: lazy memos, `Object.is`
  equality, synchronous outer batching, diamond deduplication, subscriber
  snapshots, and effect queue deduplication.
- The owner tree gives effects, bindings, listeners, region branches, and list
  rows explicit cleanup lifetimes.
- Teardown is generally robust: children and cleanups are LIFO, all cleanup
  steps are attempted, and the first error is rethrown afterward.
- Leak-focused tests cover core effects, DOM bindings, listeners, mounts,
  regions, islands, cancellation, retry, and stale asynchronous results.

### Static-site delivery and security

- The package is genuinely small:

  | Entry | Gzip | Raw |
  | --- | ---: | ---: |
  | `domjuggler/core` | 1.82 KB | 4.79 KB |
  | `domjuggler/dom` | 3.52 KB | 8.84 KB |
  | `domjuggler/islands` | 1.44 KB | 3.07 KB |
  | `domjuggler` | 4.92 KB | 11.97 KB |
  | `domjuggler/standalone` | 4.06 KB | 11.32 KB |

- The standalone file is self-contained and exposes exactly the root public
  API, making it a good fit for production static sites without a bundler.
- DOM content is created with text and real nodes rather than HTML strings.
- The repository-wide source guard found no banned HTML or script sinks across
  123 scanned files.
- Security documentation generally distinguishes safe runtime behavior from
  caller responsibility around generic attributes, properties, URLs, island
  names, and untrusted props.

### Documentation, examples, and packaging

- The `enhance()` versus `mount()` SSR and ownership explanation is excellent,
  including no-JavaScript behavior, layout shift, selector drift, and the
  destructive nature of broad `text()` targets.
- Cleanup documentation is unusually thorough for a small runtime.
- The repository contains ten examples: eight Vite examples and two
  no-bundler examples. The local gate verifies the eight Vite examples and the
  self-hosted `static-dropin` demo; the esm.sh CDN demo requires post-publish
  verification.
- The examples use public entry points and real DOM construction rather than
  internal modules or unsafe string rendering.
- All local Markdown links and heading anchors resolve.
- Package exports, type declarations, standalone shape, and tarball contents
  validate successfully.

## Findings To Address First

### 1. High: legitimate large fan-out is mistaken for an infinite loop — resolved

**Status: resolved on 2026-07-19.** `flushEffects()` now limits repeated runs
per effect within a flush rather than counting every distinct dequeued effect.
A unit regression verifies that 1,001 effects all update and remain live on a
second write. The text below records the original defect.

`src/internal/graph.ts:44` defines a hard update limit of 1,000, while
`src/internal/graph.ts:448` increments the counter once for every dequeued
effect. This measures total queue width rather than recursive or repeated
update depth.

A reproduction with one signal and 1,001 independent effects produced this
result:

- the write threw `Reactive update depth exceeded.`;
- only 1,000 effects reran;
- one subscriber remained stale.

The failure persists on subsequent distinct writes: the same over-wide queue
exceeds the limit and is cleared again, so the graph continues throwing and
leaving a subscriber stale rather than recovering after the first error.

The core benchmark stops at exactly 1,000 effects, so it misses the first
invalid case. A large table, shared theme signal, or SPA-wide state source can
reach this without containing a cycle.

### 2. High: `each()` can leave live orphan rows after a render error — resolved

**Status: resolved on 2026-07-19.** New rows created during a failed
reconciliation are disposed in reverse order, mixed-list removals are deferred
until every new row renders successfully, and the previously committed rows
remain intact. Initial `when()` / `each()` failures dispose scopes and remove
anchors before rethrowing. Browser regressions cover initial failure, append
failure, mixed reconciliation, reactive leak prevention, and returned cleanup
completeness. The text below records the original defect.

`src/dom/each.ts:93` commits `rows` only after reconciliation returns, but new
rows are inserted sequentially before reconciliation has completed.

In a browser reproduction, updating `['a']` to `['a', 'b', 'bad']` while the
`bad` row threw left the `b` row mounted. Calling the returned list cleanup
removed `a` and the anchors, but not `b`; its reactive text binding continued
to update.

Initial `when()` and `each()` failures have the same transactional weakness:
they can leave anchors or partially rendered DOM even though the function
throws before returning a cleanup handle. Use inside `enhance()` is safer
because eventual disposal of the outer owner can recover child scopes, but
standalone use can leak permanently.

### 3. High: ownership and dependency tracking are synchronous, but async callbacks are accepted — resolved

**Status: resolved on 2026-07-19.** The public types now reject direct async
callbacks passed to `effect()`, `root()`, `enhance()`, and `mount()`. A runtime
guard catches PromiseLike results hidden behind `() => void` typing, consumes
eventual rejection, throws a synchronous `TypeError`, and disposes work created
synchronously before the callback returned. The lifecycle, core, DOM, API,
TypeScript, and technical guides now explain synchronous owner and tracking
windows, including event/timer callbacks and the deliberately awaited island
`init()` exception. A guard cannot cancel work already started by an async
function, so cancellation remains the caller's responsibility. The text below
records the original defect.

`src/internal/owner.ts:51` restores the previous owner as soon as its callback
returns. The computation context in `src/internal/graph.ts` behaves the same
way. TypeScript nevertheless accepts async callbacks through the `() => void`
overloads in `src/dom/enhance.ts:13` and `src/core/effect.ts:33`.

Consequences include:

- bindings and effects created after `await` are outside the original owner;
- signal reads after `await` are not dependencies of the effect;
- promised setup or effect cleanups are ignored;
- `onCleanup()` after `await` is silently dropped;
- asynchronous rejections do not follow the documented synchronous error path;
- work created later inside click or timer callbacks is not owned merely because
  the callback was declared inside `enhance()`.

A browser reproduction confirmed that a binding created after `await`
continued updating after its enhancement cleanup ran.

Island `init()` is the deliberate exception: its returned promise is awaited by
the islands runtime.

A plain `() => void` overload cannot reject Promise-returning callbacks because
TypeScript deliberately permits their return values to be discarded. Possible
enforcement options include a conditional generic that excludes `PromiseLike`
results and a runtime thenable check, but both have tradeoffs. Prominent
synchronous-context documentation is required even if runtime or type-level
guards are added.

### 4. Medium-high: island cleanup handles are generation-blind — resolved

**Status: resolved on 2026-07-19.** Cleanup handles now capture their hydration
token and cannot dispose a later generation. Pending tasks remain chained per
element: after disposal, a replacement waits for stale async `init()` and its
cleanup to settle before starting, so old teardown cannot undo the new
instance. Browser regressions cover both stale handles and the overlapping-init
race. Documentation records the serialization tradeoff: an arbitrary init
promise cannot be forcibly canceled, and one that never settles delays its
replacement. The text below records the original defect.

The cleanup closures created by `schedule()` in
`src/islands/runtime.ts:246` retain only the element, not the token or hydration
generation.

After disposing and hydrating the same element again, invoking an old cleanup
handle tears down the newer island. This contradicts the general cleanup
contract in `docs/lifecycle-and-cleanup.md:20` and `docs/core.md:202`, which says
cleanups returned by public APIs are safe to call repeatedly.

Overlapping asynchronous island generations have a related race. Disposing a
pending attempt removes it from bookkeeping and permits a new hydration while
the old `init()` is still running. When the older init eventually returns, its
stale cleanup or its own DOM work can undo the newer active instance.

### 5. Medium: a throwing memo can strand its dependent effect — resolved

**Status: resolved on 2026-07-19.** Dependency checking now runs inside the
effect's existing error boundary. When an upstream memo throws, the dependent
effect unsubscribes, disposes its owner and previous cleanup, and propagates the
error instead of remaining half-live. The memo stays dirty and can still retry
on a later direct read, but the failed effect does not revive. A unit regression
locks the error, cleanup, non-revival, and memo-retry behavior. The text below
records the original defect.

For an effect in the `check` state, `hasSourceChanged()` is evaluated before
`runEffect()` enters its error-handling block (`src/internal/graph.ts:262`). If
an upstream memo throws there:

- the effect is not disposed;
- its previous cleanup does not run;
- the memo loses the source subscription that could wake it again;
- later source recovery does not rerun the dependent effect.

This leaves the effect in an inconsistent middle state: neither live and
recoverable nor disposed with its cleanup completed. Direct memo reads can
retry after an error in the implementation and tests, but that behavior is not
clearly promised in the user documentation; the defect here is the stranded
effect and resource lifetime, not a strong documentation contradiction.

### 6. High teaching/security issue: the JSON seed handoff is described as unconditionally safe — resolved

**Status: resolved on 2026-07-19.** The example now distinguishes a
non-executing script type from safe HTML serialization, requires escaping `<`
for dynamic script-data JSON, calls out attribute-context escaping, and
validates the parsed seed shape at runtime. The text below records the original
teaching issue.

`examples/mount-basic/README.md:36` and
`examples/mount-basic/index.html:12` describe JSON inside a
`script` element with an `application/json` type as a safe handoff that avoids
escaping problems.

The type prevents the payload from executing as JavaScript, but the HTML parser
still recognizes a literal closing script sequence. User-derived JSON therefore
requires context-safe serialization, including escaping `<`, and the parsed
value still needs runtime shape validation.

The fixed Ada payload is harmless. The reusable security advice is too
absolute and can teach an XSS vulnerability.

## Other Runtime And API Issues

### Default island props are typed unsafely — resolved

**Status: resolved on 2026-07-19.** `createIslandRuntime()` now defaults
`Props` to `unknown`. Canonical snippets validate before reading `start`, and
the islands guide documents that valid JSON may be a primitive, array, or
`null`. The text below records the original type and documentation mismatch.

`createIslandRuntime()` defaults `Props` to `Record<string, unknown>` at
`src/islands/runtime.ts:79`, but the default JSON parser accepts every valid JSON
value, including `null`, arrays, strings, and numbers.

Several canonical JavaScript snippets access `props.start` directly and crash
for valid markup such as `data-props='null'`. The live TypeScript island example
correctly accepts `unknown` and validates it, but its README and several main
guides have drifted to the unsafe version.

Dynamic `data-props` values also need explicit context-aware HTML attribute
escaping guidance.

### RUNTIME-01: Function-valued properties are mistaken for accessors

`src/dom/bind.ts:10` treats every function as a reactive accessor. Therefore:

```ts
prop(customElement, 'callback', handler);
```

invokes `handler` immediately and assigns its return value. Assigning a function
requires the undocumented wrapper convention `() => handler`. This matters for
custom elements and other callback-valued properties.

**Decision for RUNTIME-01:** preserve the existing binding rule: a direct
function is an accessor, while `() => handler` assigns a function value. Resolve
the issue with types, JSDoc, public documentation, and regression coverage; do
not add another static-property API.

### RUNTIME-02: CSS-string styles lose `!important`

`src/dom/style.ts:74` stores `getPropertyValue()` but not
`getPropertyPriority()`. Reapplying `color: red !important` therefore produces
ordinary `color: red`.

### RUNTIME-03 and RUNTIME-04: invalid island strategies and undocumented fallbacks

The default strategy getter casts any `data-client` string to the strategy
union. The scheduler's default branch is `load`, so a typo such as
`data-client="visble"` silently defeats lazy activation rather than reporting
invalid markup.

**Decision for RUNTIME-03:** preserve the documented missing-attribute default
while failing closed for invalid markup. If `data-client` is absent, use `load`;
if it contains a recognized strategy, activate normally; if it is present but
empty or unknown, route the failure through `onError` and leave the island
inactive. Regression coverage must distinguish all three cases.

The public islands guide mentions that `idle` has a timeout fallback, but omits
the exact degradation semantics:

- the `idle` fallback is specifically a one-millisecond timer, making it
  near-eager rather than meaningfully idle;
- `visible` becomes scheduled load without `IntersectionObserver`;
- `media` with no query becomes scheduled load.

### RUNTIME-05: large keyed-list removal can become quadratic

Each removed row disposes its owner separately. `detachOwner()` in
`src/internal/owner.ts:116` performs `indexOf()` followed by `splice()` on the
shared parent array for every row, producing quadratic ownership-array churn
when a large list is cleared.

**Acceptance criteria for RUNTIME-05:** gating coverage must remain
deterministic—correctness plus an operation-count or structural complexity
assertion, never a wall-clock threshold. Before/after timing evidence belongs in
the deliberately non-gating `bench/` harness and does not decide TOOL-04.

### RUNTIME-06: standalone memo lifetime is under-documented

`memo()` returns only an accessor and has no standalone disposer. A dynamically
created memo outside an owner can remain subscribed to a long-lived source
indefinitely. The lifecycle guide omits `memo()` from its ownership table; it
should distinguish intentional module/page-lifetime memos from dynamic memos
that belong inside `root()`, `enhance()`, or `mount()`.

## SPA And Hybrid Assessment

The runtime can support small SPAs, while the teaching and lifecycle ergonomics
remain intentionally smaller than the static-site path.

The runnable `hybrid-navigation` example now demonstrates:

- route and `popstate` transitions;
- disposal of the previous mount before mounting the next view;
- a persistent server-owned shell with a client-owned route region;
- cancellation of route-scoped asynchronous work with `AbortController`.

It deliberately remains small. Two runnable completion tasks remain:

- **EXAMPLE-07:** extend `hybrid-navigation` to demonstrate fragment or island
  disposal during partial navigation;
- **EXAMPLE-08:** extend the same example to demonstrate recovery from render
  and effect errors.

The example makes the critical mount rule concrete: clearing route DOM does not
dispose the previous route's effects and listeners, so its cleanup must run
before the next `mount()`.

The following are accepted design constraints, not open completion tasks.
They remain important for SPA users to understand:

- `each()` renders once per key; immutable replacement of an item with the same
  key does not update its row unless the row closes over separate signals;
- render-time indexes remain creation-time indexes after reordering;
- `mount()` cleanup stops reactive work but leaves its last DOM in place;
- there is no router, resource abstraction, error boundary, or automatic async
  cancellation;
- keyed reconciliation prioritizes simple linear behavior over a
  longest-increasing-subsequence pass and may move more DOM than necessary.

These limits are reasonable while SPA remains explicitly secondary. The route
example now makes the hybrid claim concrete without turning domjuggler into a
framework.

## Example And Documentation Completion Tasks

### Examples

- **EXAMPLE-01 — open:** `islands-basic` uses empty or placeholder HTML and
  calls `mount()` for both islands. It does not demonstrate enhancing useful
  server-rendered fallback content, which is the most important static-first
  island pattern.
- **EXAMPLE-02 — open:** `async-data` lacks `AbortController`, an owner cleanup,
  or a disposed/request generation guard. Its request may finish after a hybrid
  or SPA view is gone.
- Resolved on 2026-07-19: `hybrid-navigation` demonstrates route-scoped
  `AbortController` cleanup and ignores expected abort results.
- Resolved on 2026-07-19: the mount seed parser validates the parsed value's
  runtime shape before using it.
- **EXAMPLE-03 — open:** dynamic output is not consistently announced to
  assistive technology: the relevant examples lack `aria-live`, status/alert
  roles, `aria-busy`, and input-hint association.
- **EXAMPLE-04 — open:** Vite example navigation assumes deployment at `/`, so
  links break when the examples are hosted below a path prefix.
- **EXAMPLE-05 and EXAMPLE-06 — open:** only `load` and `visible` are exercised
  by the live islands example; `idle`, `media`, retry, disposal, and visible
  error handling are test/docs-only. EXAMPLE-01, EXAMPLE-05, and EXAMPLE-06 form
  one ordered `islands-basic` workstream: establish the enhance-first fallback
  in EXAMPLE-01, then add the lifecycle demonstrations without creating another
  page.

### Documentation drift

- **DOC-01 — open:** complete-looking public-entry lists omit the exported
  `domjuggler/standalone` entry.
- Resolved on 2026-07-19: the islands public-surface list includes
  `IslandModuleLike`.
- Resolved on 2026-07-19: the islands README mirrors the runtime validation
  used by its live source.
- Resolved on 2026-07-19: the technical deep dive describes the gating
  cross-browser matrix and both the bundler and standalone build
  configurations.
- **DOC-02 — open:** `docs/dom.md` says client-mounted content is categorically
  not crawlable; the more accurate claim is that it is absent from initial HTML
  and not reliably available to all crawlers.
- **DOC-03 — open:** some JSDoc says `load` means immediate page-load hydration,
  although it is a queued task after any `start()` or `scan()` call.
- **DOC-04 — open:** empty text is described as leaving one text node, while
  assigning an empty string actually leaves no child node.

All local links and anchors are valid today. Automated link/anchor enforcement
is tracked as **TOOL-02**; opt-in semantic snippet validation is tracked
separately as **TOOL-03**.

## Tooling And Release Completion Tasks

CI and the example build/smoke gaps are resolved. The remaining tooling and
release-policy work is required by the completion tracker:

- Resolved on 2026-07-19: `.github/workflows/ci.yml` runs the full gate on pushes
  and pull requests.
- Resolved on 2026-07-19: `npm run check` production-builds all Vite examples,
  syncs the standalone demo, and browser-smokes both built delivery paths.
- **TOOL-01 — open:** inline no-bundler scripts are not type-checked.
- **TOOL-02 — open:** no local Markdown link and heading-anchor checker runs in
  the main validation gate.
- **TOOL-03 — open:** semantic documentation-snippet validation has no defined
  supported-fence contract or gate. This task is opt-in: define explicit fence
  markers and the minimum compile harness before implementing validation.
- **TOOL-04 — open:** size and benchmark reports are non-gating, so the
  project's size/performance goals have no regression budgets. Decide whether
  to keep that policy explicitly or introduce budgets.
- **TOOL-05 — open:** coverage is optional and non-gating. Decide whether to
  preserve that policy explicitly or introduce a minimum threshold.

## Scope Boundary: Review Completion Is Not Release Readiness

Reaching 100% on this tracker closes the codebase review. It does not mean every
release or post-publish operation is complete. The following work remains
outside this review and must stay in the separate release plan:

- verify the esm.sh CDN demo after `0.1.0` is published;
- decide the deferred CHANGELOG or Changesets workflow;
- decide whether publishing uses npm provenance;
- decide whether to enable a dependency-update bot.

The earlier repository-URL mismatch is already resolved. The external tasks
above are intentionally excluded from the 32-item review denominator because
one is post-publish-only and the others are release-process policy decisions.

## Validation Results

The following checks passed during this review:

- library, example, and tooling type-checks;
- Biome lint;
- library and standalone builds;
- production build of all eight Vite examples;
- 20 test files and 328 tests across Chromium, Firefox, and WebKit;
- browser smoke tests for all eight Vite examples and the self-hosted
  no-bundler example;
- package export, standalone-surface, tarball-content, publint, and package-type
  validation;
- repository HTML/script-sink guard across 123 files;
- the exact `npm run check` command used by CI and `prepublishOnly`;
- benchmark harness;
- local Markdown link and heading-anchor validation.

Coverage from the optional full-source report:

| Metric | Coverage |
| --- | ---: |
| Statements | 91.43% |
| Branches | 78.50% |
| Functions | 96.12% |
| Lines | 92.02% |

## Completed Original Priority Track

1. [x] Correct the JSON handoff and island prop examples. Completed on
   2026-07-19 with runtime seed validation, `unknown` default props, validated
   snippets, and context-aware serialization guidance.
2. [x] Correct the 1,001-effect fan-out failure by detecting repeated executions
   rather than counting all distinct dequeued effects. Completed on 2026-07-19
   with a per-effect run limit and regression coverage.
3. [x] Make `each()` reconciliation transactional on render failure.
   Completed on 2026-07-19 with initial-region rollback, update transaction
   rollback, preserved committed rows, and browser regression coverage.
4. [x] Prominently document the synchronous ownership/tracking contract, then
   evaluate conditional Promise-excluding types and runtime thenable detection.
   Completed on 2026-07-19 with conditional public types, runtime guards, cleanup
   regressions, and lifecycle guidance across the public documentation.
5. [x] Make island cleanup handles generation-aware and serialize or safely
   cancel overlapping init generations. Completed on 2026-07-19 with
   token-capturing cleanup handles, per-element task serialization, race
   regressions, and lifecycle documentation.
6. [x] Repair the memo-to-effect failure path. Completed on 2026-07-19 by
   applying the effect failure boundary to dependency checking, with cleanup,
   non-revival, and direct memo-retry regression coverage.
7. [x] Add a runnable hybrid/SPA navigation and teardown example. Completed on
   2026-07-19 with a persistent server-owned shell, query-string History API
   routing, explicit pre-mount disposal, route-owned request cancellation,
   accessibility state, production build coverage, and a Chromium interaction
   smoke.
8. [x] When the deferred CI work is taken up, include example builds and
   targeted regression coverage for the confirmed edge cases. Completed on
   2026-07-19 with GitHub Actions, Vite and standalone build smoke in `check`,
   and all confirmed runtime regressions included through the full test matrix.

## Final Assessment

domjuggler already has a better static-enhancement foundation than many much
larger libraries. Its size, package boundaries, enhancement model, lifecycle
architecture, security posture, and no-bundler support strongly serve the main
goal.

All eight original numbered priorities are complete: the confirmed runtime
failures are resolved, the hybrid lifecycle claim has a runnable example, and
CI exercises the same expanded gate as publishing. The review remains **in
progress** until every item in the 23-task completion backlog is checked and the
tracker reaches 100%. Reaching that milestone closes this review, not the
separate release-readiness plan described above.
