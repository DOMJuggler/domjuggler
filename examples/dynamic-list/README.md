# dynamic-list

This example shows the anchored DOM operators `when()` and `each()` — no VDOM,
no full-subtree re-render.

## Run it

From the repository root:

```bash
npm run examples:dev
```

Then open the printed URL and go to `/dynamic-list/`. Add todos, tick a few,
**Reverse** the list, and remove rows. Open the console to see each removed
row's cleanup fire.

## What it demonstrates

- **`when()`** renders the "No todos yet" message only while the list is empty,
  swapping on the boolean flip rather than on every list change.
- **`each()`** is a keyed list (keyed by `id`). `render` runs **once per key**:
  - its item/index accessors publish same-key replacements and current positions
    without re-running `render`;
  - reversing the list **moves** existing rows instead of rebuilding them, so a
    row's checkbox state survives reordering (per-item state lives in a
    row-local `signal`);
  - removing a todo disposes that row's scope — its effects, listeners, and the
    `onCleanup()` it registered all run.
- **`classList()`** toggles the `done` class without touching other classes.

See [`app.ts`](./app.ts) for the wiring and
[`index.html`](./index.html) for the markup.

Read more in the [DOM Guide](../../docs/dom.md).
