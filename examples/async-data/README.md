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
- **`when()` per state** — one region for loading, one for error, one for
  loaded. Only one is active at a time, and each tears down when its branch
  deactivates.
- **`prop()`** disables the button while a request is in flight, which also
  prevents overlapping requests.
- **`text()`** binds the error message and the loaded profile fields, so the
  same region updates if the underlying signal changes.

The fetch is simulated (`fetchUser`) so the example works offline and the error
path is easy to trigger. In a real app, replace it with `fetch()`:

```ts
const response = await fetch('/api/user');
if (!response.ok) {
  throw new Error(`Request failed: ${response.status}`);
}
setUser(await response.json());
```

For overlapping requests beyond simple button-disabling, guard the result with a
request token so a stale response cannot overwrite a newer one.

Read more in the [DOM Guide](../../docs/dom.md).
