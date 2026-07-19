# mount-basic

This example shows the `mount()` pattern with a server-data handoff: the server
keeps seed data in the HTML, the client reads it, and `mount()` injects a
client-built component initialized from that data.

Use `mount()` (not `enhance()`) when the script owns the container's contents.
`mount()` clears existing children before `setup` runs; `enhance()` preserves
them.

## Run it

From the repository root:

```bash
npm run examples:dev
```

Then open the printed URL and go to `/mount-basic/`. The card greets `Ada` and
starts at count `5` — both read from the seed data — and the button is
interactive.

## How it works

[`index.html`](./index.html) keeps the seed data in a JSON script tag and leaves
an empty container for the client:

```html
<script type="application/json" id="seed-data">
  { "name": "Ada", "count": 5 }
</script>

<div id="app"></div>
```

A non-JavaScript `<script>` tag keeps this fixed JSON payload from executing,
but it does not make arbitrary serialized data safe for an HTML document. The
HTML parser can still end the element when user-derived JSON contains a closing
script sequence. Serialize dynamic JSON for the script-data context on the
server (at minimum escape `<`, commonly as `\u003c`) and validate the parsed
shape in the client. Attribute-based JSON needs its own quote-aware HTML
escaping. The fixed Ada payload above contains no dynamic data.

[`app.ts`](./app.ts) does three things:

1. **Read and validate** the seed with `JSON.parse(element.textContent)` plus a
   runtime shape check. Valid JSON can still have the wrong type or fields.
2. **Build a component** — `createCounterCard()` creates its DOM, binds `text()`
   to a signal, and attaches a click handler with `on()`. Its reactive work is
   owned by the surrounding `mount()` scope, so it is cleaned up with it.
3. **Mount** — `mount(app, …)` clears the container and injects the component,
   seeded from the HTML data.

Read more in [DOM Guide](../../docs/dom.md).
