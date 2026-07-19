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
Back and Forward exercise the same transition through `popstate`.

## What it demonstrates

- A persistent, server-rendered shell enhanced once with `enhance()`.
- Query-string navigation with `history.pushState()` and `popstate`, so the
  example does not require a server fallback for client-only pathnames.
- Explicit `disposeRoute()` before every `mount()`. Clearing route DOM alone
  would not dispose the previous route's effects, listeners, or cleanups.
- Route-scoped `AbortController` cleanup registered synchronously with
  `onCleanup()`.
- An aborted result cannot update the next route; expected `AbortError` values
  are ignored.
- The current route link and loading region expose `aria-current`, `aria-live`,
  `role="status"`, and `aria-busy` state.

The profile request is simulated so the example works offline. A real route can
pass the same `controller.signal` to `fetch()`.

Read more in [Lifecycle and Cleanup](../../docs/lifecycle-and-cleanup.md).
