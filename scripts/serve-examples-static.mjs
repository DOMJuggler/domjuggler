// Tiny zero-dependency static server for the no-bundler demos.
//
// The demos must be served over HTTP: a `<script type="module">` that imports
// `./vendor/domjuggler.js` (or an esm.sh URL) is blocked by the browser's
// module CORS rules under `file://`, so a double-click will not run them. This
// serves `examples/no-bundler/` with correct MIME types and a directory index,
// using only `node:http` (no new dependency).

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = resolve(fileURLToPath(import.meta.url), '..');
const rootDir = resolve(scriptDir, '..');
const serveDir = join(rootDir, 'examples', 'no-bundler');

const PORT = Number(process.env.PORT ?? 5050);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
};

/** Resolve a request URL to a file inside serveDir, or null if it escapes. */
function resolvePath(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0] ?? '/');
  // Strip the leading slash so join treats it as relative, then normalize.
  const relative = normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  let target = join(serveDir, relative);
  // Containment check: target must stay within serveDir.
  if (target !== serveDir && !target.startsWith(serveDir + sep)) return null;
  if (existsSync(target) && statSync(target).isDirectory()) {
    target = join(target, 'index.html');
  }
  return target;
}

const server = createServer((req, res) => {
  let target;
  try {
    // resolvePath() decodes the URL, which throws on malformed escapes (e.g. "%").
    target = resolvePath(req.url ?? '/');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('400 Bad Request');
    return;
  }
  if (!target || !existsSync(target) || statSync(target).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
    return;
  }
  const type = MIME[extname(target)] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type });
  createReadStream(target).pipe(res);
});

server.on('error', (error) => {
  const code = /** @type {{ code?: string }} */ (error).code;
  if (code === 'EADDRINUSE') {
    console.error(
      `\nserve-examples-static: port ${PORT} is already in use. Pick another, e.g. PORT=5060 npm run examples:static\n`,
    );
  } else {
    console.error(`\nserve-examples-static: ${error.message}\n`);
  }
  process.exit(1);
});

server.listen(PORT, () => {
  console.log(`\nServing examples/no-bundler/ at http://localhost:${PORT}/`);
  console.log(
    `  • http://localhost:${PORT}/static-dropin/  (works pre-publish)`,
  );
  console.log(`  • http://localhost:${PORT}/cdn-esm-sh/     (after publish)\n`);
  console.log('Press Ctrl+C to stop.');
});
