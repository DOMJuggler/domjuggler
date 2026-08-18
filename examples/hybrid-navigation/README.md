# hybrid-navigation

This example shows the lifecycle boundary needed for a small hybrid or SPA-style
application: the server owns the page shell and navigation, while `mount()` owns
only the route view.

## Run it

From the repository root:

```bash
npm run examples:dev
```

Open the printed URL and go to `/hybrid-navigation/`. Navigate to **Async
profile**, then return to **Home** before the simulated request finishes. The
live lifecycle log confirms that route disposal aborted the request. Browser
Back and Forward exercise the same transition through `popstate`. Then try
**Gallery** (route-owned islands) and **Unstable** (failure recovery).

## What it demonstrates

- A persistent, server-rendered shell enhanced once with `enhance()`.
- Query-string navigation with `history.pushState()` and `popstate`, so the
  example does not require a server fallback for client-only pathnames.
- A document title that follows the current route for browser history and
  assistive technology users.
- Explicit `disposeRoute()` before every `mount()`. Clearing route DOM alone
  would not dispose the previous route's effects, listeners, or cleanups.
- Route-scoped `AbortController` cleanup registered synchronously with
  `onCleanup()`.
- An aborted result cannot update the next route; expected `AbortError` values
  are ignored.
- **Islands disposed by partial navigation** — the gallery route scans its own
  subtree (`islands.scan(routeRoot)`) and ties the returned cleanup to the
  route owner with `onCleanup()`, so leaving the route disposes its islands in
  the same teardown.
- **Recovery from render failures** — the unstable route throws on its first
  mount. `mount()` disposes the partial scope and rethrows synchronously; the
  shell catches it, reports it in the log, renders a plain fallback with a
  **Try again** button, and a retry simply mounts the route again.
- **Recovery from effect failures** — a button drives a bound effect into a
  thrown error. The error propagates to the signal write, the effect is
  disposed and never revives, and **Reload route** recovers by disposing and
  re-mounting the whole route.
- The current route link and loading region expose `aria-current`, `aria-live`,
  `role="status"`, and `aria-busy` state.

The profile request is simulated so the example works offline. A real route can
pass the same `controller.signal` to `fetch()`.

Read more in [Lifecycle and Cleanup](../../docs/lifecycle-and-cleanup.md).
