# enhance-basic

This example shows the `enhance()` pattern: HTML already exists, and
`domjuggler` attaches behavior without clearing or rebuilding it.

## Run it

From the repository root:

```bash
npm run examples:dev
```

Then open the printed URL and go to `/enhance-basic/`. The live files are
[`index.html`](./index.html) and [`counter.ts`](./counter.ts).

## How It Works

[`index.html`](./index.html) owns the counter markup and loads the example's
TypeScript entry. [`counter.ts`](./counter.ts) selects that existing root,
creates the count signal, and uses `enhance()` to bind its label and button in
place. The returned cleanup is what a host calls before removing or replacing
the root.

## Why `enhance()`

- existing HTML stays visible
- bindings and listeners are owned by the enhancement scope
- cleanup stops future reactive work and event handlers

Read more in [DOM Guide](../../docs/dom.md).
