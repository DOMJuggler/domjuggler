# reactive-bindings

This example showcases the reactive DOM bindings beyond `text()`:
`attr()`, `prop()`, `classList()`, and `style()`, driven by a `memo()`.

## Run it

From the repository root:

```bash
npm run examples:dev
```

Then open the printed URL and go to `/reactive-bindings/`. Type in the username
field — the hint, the input outline, the strength bar, and the submit button
all react live.

## What it demonstrates

- **`memo()`** — `valid` is derived, cached validity that recomputes only when
  the value changes.
- **`prop()`** — sets the submit button's `disabled` IDL property (a real
  property, not an attribute), so the button stays disabled until the value is
  valid.
- **`classList()`** — toggles `valid` / `invalid` classes on the input while
  preserving any other classes on the element.
- **`attr()`** — reflects `aria-invalid` to assistive technology.
- **`style()`** — patches controlled declarations to grow and recolor the
  strength bar.
- **`text()`** — keeps the hint message in sync.

See [`app.ts`](./app.ts) for the wiring and [`index.html`](./index.html) for the
markup.

Read more in the [DOM Guide](../../docs/dom.md).
