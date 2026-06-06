# static-dropin (no-bundler, self-hosted)

Uses domjuggler from a **single copied file** — no bundler, no CDN, works
offline. The whole public API is inlined into `vendor/domjuggler.js`, imported by
relative path from an inline `<script type="module">`.

`vendor/domjuggler.js` is generated build output (gitignored). Create it by
syncing from `dist/standalone/domjuggler.js`.

## Run

```bash
npm run build                # produces dist/standalone/domjuggler.js
npm run examples:dropin:sync # copies it into vendor/domjuggler.js
npm run examples:static      # serves examples/no-bundler/ over HTTP
# then open http://localhost:<port>/static-dropin/
```

Serve over HTTP — a `<script type="module">` cannot load relative imports from
`file://`, so double-clicking the page will not work.

This demo needs **no published package**: it loads the file you built locally.
