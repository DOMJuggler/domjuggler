# Islands

The `islands` entry point is intentionally host-agnostic.

Public surface:

- `createIslandRuntime`
- islands runtime types

Internal helpers such as prop parsing, DOM scanning, and hydration scheduling stay private.

The expected host contract is simple HTML markup with:

- an island name
- an activation strategy
- optional serialized props

Example:

```html
<div
  data-island="accordion"
  data-client="visible"
  data-props='{"open":0}'
></div>
```

The site generator or host application owns that markup contract. `domjuggler` only provides the browser runtime.

Supported activation strategies:

- `load`
- `idle`
- `visible`
- `media`

Current lifecycle guarantees:

- repeated scans should not double-init an already hydrated island
- canceling a scheduled `load` hydration prevents that queued work from running
- explicit disposal cleans up active island teardown functions
- a failed direct `hydrate()` attempt can be retried later
- those lifecycle behaviors are covered by the current browser smoke tests

Still planned:

- a dedicated error-reporting policy for background hydration failures
- broader browser-driven tests around `IntersectionObserver` and `matchMedia`
