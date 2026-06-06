# cdn-esm-sh (no-bundler, CDN)

Uses domjuggler straight from the [esm.sh](https://esm.sh) CDN — nothing to
install or copy. Everything is imported from a **single** pinned specifier
(`https://esm.sh/domjuggler@0.1.0`), which guarantees one shared copy of the
internal reactive graph.

esm.sh re-bundles from npm, so this demo resolves only **after**
`domjuggler@0.1.0` is published. Until then the import will 404.

## Run

```bash
npm run examples:static  # serves examples/no-bundler/ over HTTP
# then open http://localhost:<port>/cdn-esm-sh/  (after publish)
```

Serve over HTTP — a `<script type="module">` cannot load from `file://`.
