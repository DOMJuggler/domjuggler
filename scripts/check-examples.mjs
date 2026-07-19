// Browser-smokes every built Vite example plus the self-hosted standalone demo.
//
// This deliberately serves build output rather than source aliases. It catches
// missing chunks, bad deployment paths, module-load failures, and standalone
// copy drift that unit/browser tests against src/ cannot see.

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const scriptDir = resolve(fileURLToPath(import.meta.url), '..');
const rootDir = resolve(scriptDir, '..');
const viteDir = join(rootDir, 'examples', 'dist');
const standaloneDir = join(rootDir, 'examples', 'no-bundler', 'static-dropin');

/** @type {Record<string, string>} */
const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const pages = [
  ['/', 'domjuggler examples'],
  ['/enhance-basic/', 'enhance-basic'],
  ['/mount-basic/', 'mount-basic'],
  ['/dynamic-list/', 'dynamic-list'],
  ['/reactive-bindings/', 'reactive-bindings'],
  ['/async-data/', 'async-data'],
  ['/hybrid-navigation/', 'hybrid-navigation'],
  ['/islands-basic/', 'islands-basic'],
  ['/multi-entry-shared-state/', 'multi-entry-shared-state'],
];

// The Vite build is also served below this prefix to verify that example
// navigation and assets stay functional when not deployed at the site root.
const PREFIX = '/nested/site';

/**
 * @param {string | undefined} rawUrl
 * @returns {string | null}
 */
function resolvePath(rawUrl) {
  let pathname = decodeURIComponent(
    new URL(rawUrl ?? '/', 'http://127.0.0.1').pathname,
  );

  if (pathname === PREFIX || pathname.startsWith(`${PREFIX}/`)) {
    pathname = pathname.slice(PREFIX.length) || '/';
  }

  const isStandalone =
    pathname === '/static-dropin' || pathname.startsWith('/static-dropin/');
  const serveDir = isStandalone ? standaloneDir : viteDir;
  const requestPath = isStandalone
    ? pathname.slice('/static-dropin'.length)
    : pathname;
  const relative = normalize(requestPath).replace(/^[/\\]+/, '');
  let target = join(serveDir, relative);

  if (target !== serveDir && !target.startsWith(serveDir + sep)) {
    return null;
  }

  if (existsSync(target) && statSync(target).isDirectory()) {
    target = join(target, 'index.html');
  }

  return target;
}

const server = createServer((request, response) => {
  let target;

  try {
    target = resolvePath(request.url);
  } catch {
    response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('400 Bad Request');
    return;
  }

  if (!target || !existsSync(target) || statSync(target).isDirectory()) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('404 Not Found');
    return;
  }

  response.writeHead(200, {
    'Content-Type': MIME[extname(target)] ?? 'application/octet-stream',
  });
  createReadStream(target).pipe(response);
});

let listening = false;
let browser;

try {
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', rejectListen);
      listening = true;
      resolveListen(undefined);
    });
  });

  const address = server.address();

  if (!address || typeof address === 'string') {
    throw new Error('Example smoke server did not expose a TCP port.');
  }

  const origin = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch({ headless: true });

  console.log('\nexample browser smoke');

  for (const [path, expectedHeading] of pages) {
    const page = await browser.newPage();
    const failures = [];

    page.on('pageerror', (error) => {
      failures.push(`page error: ${error.message}`);
    });
    page.on('console', (message) => {
      if (message.type() === 'error') {
        failures.push(`console error: ${message.text()}`);
      }
    });

    const response = await page.goto(origin + path, {
      waitUntil: 'networkidle',
    });

    if (!response?.ok()) {
      throw new Error(
        `${path} returned HTTP ${response?.status() ?? 'no response'}.`,
      );
    }

    const heading = await page.locator('h1').textContent();

    if (heading?.trim() !== expectedHeading) {
      throw new Error(
        `${path} rendered heading ${JSON.stringify(heading)}; expected ${JSON.stringify(expectedHeading)}.`,
      );
    }

    if (path === '/hybrid-navigation/') {
      await page.getByRole('link', { name: 'Async profile' }).click();
      await page.getByRole('heading', { name: 'Async profile' }).waitFor();
      await page.getByRole('link', { name: 'Home' }).click();
      await page
        .locator('#lifecycle-log li')
        .filter({
          hasText: 'Disposed profile route and aborted its request.',
        })
        .waitFor();

      const events = await page.locator('#lifecycle-log li').allTextContents();

      if (
        !events.includes('Disposed profile route and aborted its request.') ||
        events.includes('Profile request completed.')
      ) {
        throw new Error(
          `hybrid-navigation did not preserve cancellation ordering: ${JSON.stringify(events)}`,
        );
      }

      // Gallery route: islands hydrate inside the route view and are
      // disposed with the route on partial navigation.
      await page.getByRole('link', { name: 'Gallery' }).click();
      const likeButton = page.locator('button[data-like]:not([disabled])');
      await likeButton.first().waitFor();
      await likeButton.first().click();

      const likeCount = await page
        .locator('[data-like-count]')
        .first()
        .textContent();

      if (likeCount?.trim() !== '1') {
        throw new Error(
          `hybrid-navigation gallery island did not react: ${JSON.stringify(likeCount)}`,
        );
      }

      await page.getByRole('link', { name: 'Home' }).click();
      await page
        .locator('#lifecycle-log li')
        .filter({ hasText: 'Disposed gallery islands with their route.' })
        .waitFor();

      // Unstable route: the first mount fails by design, the shell reports it
      // and renders a fallback, and Try again mounts the route successfully.
      await page.getByRole('link', { name: 'Unstable' }).click();
      await page.getByRole('button', { name: 'Try again' }).waitFor();
      await page.getByRole('button', { name: 'Try again' }).click();
      await page.getByRole('heading', { name: 'Unstable' }).waitFor();

      const recoveryEvents = await page
        .locator('#lifecycle-log li')
        .allTextContents();

      if (
        !recoveryEvents.some((entry) =>
          entry.includes('Route "unstable" failed to render'),
        )
      ) {
        throw new Error(
          `hybrid-navigation did not report the designed route failure: ${JSON.stringify(recoveryEvents)}`,
        );
      }
    }

    if (failures.length > 0) {
      throw new Error(`${path} failed:\n${failures.join('\n')}`);
    }

    console.log(`  ✓ ${path}`);
    await page.close();
  }

  const standalonePage = await browser.newPage();
  const standaloneFailures = [];

  standalonePage.on('pageerror', (error) => {
    standaloneFailures.push(`page error: ${error.message}`);
  });
  standalonePage.on('console', (message) => {
    if (message.type() === 'error') {
      standaloneFailures.push(`console error: ${message.text()}`);
    }
  });

  const standaloneResponse = await standalonePage.goto(
    `${origin}/static-dropin/`,
    { waitUntil: 'networkidle' },
  );

  if (!standaloneResponse?.ok()) {
    throw new Error('The self-hosted standalone example did not load.');
  }

  await standalonePage.locator('[data-increment]').click();

  if ((await standalonePage.locator('[data-count]').textContent()) !== '1') {
    throw new Error('The self-hosted standalone counter did not update.');
  }

  if (standaloneFailures.length > 0) {
    throw new Error(`static-dropin failed:\n${standaloneFailures.join('\n')}`);
  }

  console.log('  ✓ /static-dropin/');
  await standalonePage.close();

  // Path-prefix deployment: the same build served below a prefix must keep
  // its relative links, assets, and module loading working.
  const prefixedPage = await browser.newPage();
  const prefixedFailures = [];

  prefixedPage.on('pageerror', (error) => {
    prefixedFailures.push(`page error: ${error.message}`);
  });
  prefixedPage.on('console', (message) => {
    if (message.type() === 'error') {
      prefixedFailures.push(`console error: ${message.text()}`);
    }
  });

  const prefixedResponse = await prefixedPage.goto(`${origin}${PREFIX}/`, {
    waitUntil: 'networkidle',
  });

  if (!prefixedResponse?.ok()) {
    throw new Error('The prefixed example index did not load.');
  }

  await prefixedPage.getByRole('link', { name: 'enhance-basic' }).click();
  await prefixedPage.getByRole('heading', { name: 'enhance-basic' }).waitFor();
  await prefixedPage.locator('[data-increment]').click();

  if ((await prefixedPage.locator('[data-count]').textContent()) !== '1') {
    throw new Error('The prefixed enhance-basic counter did not update.');
  }

  if (prefixedFailures.length > 0) {
    throw new Error(
      `path-prefix deployment failed:\n${prefixedFailures.join('\n')}`,
    );
  }

  console.log(`  ✓ ${PREFIX}/ (path-prefix deployment)`);
  console.log('  ✓ all good');
  await prefixedPage.close();
} finally {
  await browser?.close();

  if (listening) {
    await new Promise((resolveClose) => {
      server.close(() => resolveClose(undefined));
    });
  }
}
