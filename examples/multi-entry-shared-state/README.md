# multi-entry-shared-state

This example shows the headline shared-state feature: two **separate entry
points** share one signal through a normal ESM module. `domjuggler` needs no
store API — if two entries import the same module URL, they share its closure.

## Run it

From the repository root:

```bash
npm run examples:dev
```

Then open the printed URL and go to `/multi-entry-shared-state/`. Click `+1` in
the main panel and watch the readout in the header update, even though the two
scripts never reference each other.

## How it works

[`index.html`](./index.html) loads two independent module scripts:

```html
<script type="module" src="./panel-readout.ts"></script>
<script type="module" src="./panel-button.ts"></script>
```

[`counter-store.ts`](./counter-store.ts) is the only shared state:

```ts
import { signal } from "domjuggler/core";

export const [count, setCount] = signal(0);
```

[`panel-button.ts`](./panel-button.ts) enhances the button panel and writes to
the shared signal. [`panel-readout.ts`](./panel-readout.ts) enhances the header
and only reads it. Because both `import` the same `counter-store.ts`, a write
from one entry point is observed by the other.

Read more in [Recipes](../../docs/recipes.md).
