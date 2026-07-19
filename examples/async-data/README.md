# async-data

This example shows the common real-world pattern that the render-once model is
not obvious about: **fetching data and rendering loading / error / loaded
states**. A status signal drives the UI; `when()` regions swap as it changes.

## Run it

From the repository root:

```bash
npm run examples:dev
```

Then open the printed URL and go to `/async-data/`. Press **Load profile** to
see the loading state resolve to a profile card. Tick **Simulate failure**
first to see the error path, then press Load again to retry.

## What it demonstrates

- A `status` signal (`idle | loading | error | loaded`) is the single source of
  truth; `user` and `error` signals hold the result.
- **Owned cancellation** — an `AbortController` lives in the synchronous
  setup, and `onCleanup(() => controller?.abort())` is registered before any
  request exists, so disposing the scope aborts an in-flight request. Each new
  load aborts the previous one first.
- **Stale-result guards** — every continuation checks `signal.aborted` before
  writing, and expected `AbortError` rejections are swallowed, so a superseded
  request can never overwrite a newer one.
- **`when()` per state** — one region for loading, one for error, one for
  loaded. Only one is active at a time, and each tears down when its branch
  deactivates.
- **`prop()`** disables the button while a request is in flight, and
  **`attr()`** mirrors the busy state as `aria-busy`; the output region is a
  polite live region, so state changes are announced to assistive technology.
- **`text()`** binds the error message and the loaded profile fields, so the
  same region updates if the underlying signal changes.

The fetch is simulated (`fetchUser`) so the example works offline and the error
path is easy to trigger. It honors `AbortSignal` exactly the way `fetch()`
does, so a real app only swaps the transport:

```ts
const response = await fetch('/api/user', { signal: abortSignal });
if (!response.ok) {
  throw new Error(`Request failed: ${response.status}`);
}
setUser(await response.json());
```

The same pattern is written up as a copy-paste recipe in
[Cancellable Async Work](../../docs/recipes.md#cancellable-async-work).

Read more in the [DOM Guide](../../docs/dom.md).
