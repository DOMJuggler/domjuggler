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
const splitDistDir = join(rootDir, 'dist');
const splitFixtureDir = join(rootDir, 'tests', 'fixtures', 'split-dist');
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
  ['/split-dist/', 'split-dist'],
];

// The Vite build is also served below this prefix to verify that example
// navigation and assets stay functional when not deployed at the site root.
const PREFIX = '/nested/site';
const TRUSTED_TYPES_CSP = "require-trusted-types-for 'script'";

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
  const isSplitFixture =
    pathname === '/split-dist' || pathname.startsWith('/split-dist/');
  const isSplitDist = pathname === '/dist' || pathname.startsWith('/dist/');

  let serveDir = viteDir;
  let requestPath = pathname;

  if (isStandalone) {
    serveDir = standaloneDir;
    requestPath = pathname.slice('/static-dropin'.length);
  } else if (isSplitFixture) {
    serveDir = splitFixtureDir;
    requestPath = pathname.slice('/split-dist'.length);
  } else if (isSplitDist) {
    serveDir = splitDistDir;
    requestPath = pathname.slice('/dist'.length);
  }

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

  const extension = extname(target);
  /** @type {Record<string, string>} */
  const headers = {
    'Content-Type': MIME[extension] ?? 'application/octet-stream',
  };

  if (extension === '.html') {
    headers['Content-Security-Policy'] = TRUSTED_TYPES_CSP;
  }

  response.writeHead(200, headers);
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

    if (response.headers()['content-security-policy'] !== TRUSTED_TYPES_CSP) {
      throw new Error(
        `${path} was not served with the Trusted Types CSP smoke policy.`,
      );
    }
    const heading = await page.locator('h1').textContent();

    if (heading?.trim() !== expectedHeading) {
      throw new Error(
        `${path} rendered heading ${JSON.stringify(heading)}; expected ${JSON.stringify(expectedHeading)}.`,
      );
    }

    if (path === '/enhance-basic/') {
      const increment = page.getByRole('button', { name: '+1' });
      await increment.focus();
      await page.keyboard.press('Enter');

      if ((await page.locator('[data-count]').textContent()) !== '1') {
        throw new Error(
          'enhance-basic did not update from keyboard activation.',
        );
      }
    }

    if (path === '/mount-basic/') {
      const increment = page.getByRole('button', { name: '+1' });
      await increment.click();

      const greeting = await page.locator('#app').textContent();
      const count = await page.getByRole('status').textContent();

      if (!greeting?.includes('Hello Ada') || count?.trim() !== 'Count: 6') {
        throw new Error(
          `mount-basic did not render and update its seeded counter: ${JSON.stringify({ greeting, count })}`,
        );
      }
    }

    if (path === '/dynamic-list/') {
      const input = page.getByRole('textbox', { name: 'New todo' });
      await input.fill('Keep state while moving');
      await input.press('Enter');

      const row = page
        .getByRole('listitem')
        .filter({ hasText: 'Keep state while moving' });
      const checkbox = row.getByRole('checkbox');
      await checkbox.check();
      await page.getByRole('button', { name: 'Reverse' }).click();

      const firstRow = await page.locator('#list > li').first().textContent();

      if (
        !firstRow?.includes('Keep state while moving') ||
        !(await checkbox.isChecked())
      ) {
        throw new Error(
          'dynamic-list did not move the keyed row while preserving checkbox state.',
        );
      }
    }

    if (path === '/reactive-bindings/') {
      const input = page.getByRole('textbox', { name: 'Username' });
      const submit = page.getByRole('button', { name: 'Create account' });

      // Before any typing: the field is server-rendered with a value, so
      // enhancement has to seed its signal from the DOM. Seeding with ''
      // leaves a valid-looking field reported as empty and unsubmittable.
      const seededValue = await input.inputValue();
      const seededHint = await page.getByRole('status').textContent();

      if (
        seededValue !== 'Ada' ||
        seededHint?.trim() !== 'Looks good!' ||
        (await submit.isDisabled())
      ) {
        throw new Error(
          `reactive-bindings ignored the field's existing value: ${JSON.stringify({ seededValue, seededHint })}`,
        );
      }

      // Typing has to drive the bindings in both directions, so assert a state
      // the seeded value does not already satisfy. Going straight from one
      // valid value to another would pass with the input listener removed.
      await input.fill('Gr');

      const invalidHint = await page.getByRole('status').textContent();
      const invalidAria = await input.getAttribute('aria-invalid');

      if (
        invalidHint?.trim() !== 'Enter at least 3 characters (2/3).' ||
        invalidAria !== 'true' ||
        !(await submit.isDisabled())
      ) {
        throw new Error(
          `reactive-bindings did not reflect an invalid value: ${JSON.stringify({ invalidHint, invalidAria })}`,
        );
      }

      await input.fill('Grace');

      const hint = await page.getByRole('status').textContent();
      const ariaInvalid = await input.getAttribute('aria-invalid');

      if (
        hint?.trim() !== 'Looks good!' ||
        ariaInvalid !== 'false' ||
        (await submit.isDisabled())
      ) {
        throw new Error(
          `reactive-bindings did not update its validation state: ${JSON.stringify({ hint, ariaInvalid })}`,
        );
      }
    }

    if (path === '/async-data/') {
      const load = page.getByRole('button', { name: 'Load profile' });
      const output = page.getByRole('status');
      await load.click();

      if (
        !(await load.isDisabled()) ||
        (await output.getAttribute('aria-busy')) !== 'true'
      ) {
        throw new Error(
          'async-data did not expose its loading and busy states.',
        );
      }

      await output.getByText('Ada Lovelace').waitFor();

      if (
        !(await output.getByText('ada@example.com').isVisible()) ||
        (await output.getAttribute('aria-busy')) !== 'false'
      ) {
        throw new Error('async-data did not render the loaded profile.');
      }
    }

    if (path === '/islands-basic/') {
      const eagerIsland = page.locator('[data-island="counter"]').first();
      await eagerIsland.getByRole('button', { name: '+1' }).click();

      if (
        (await eagerIsland.locator('[data-count]').textContent())?.trim() !==
        '4'
      ) {
        throw new Error('islands-basic did not hydrate its eager counter.');
      }
    }

    if (path === '/multi-entry-shared-state/') {
      await page.getByRole('button', { name: '+1' }).click();

      const local = await page.locator('[data-count]').textContent();
      const shared = await page.locator('[data-total]').textContent();

      if (local?.trim() !== '1' || shared?.trim() !== 'Total is 1') {
        throw new Error(
          `multi-entry-shared-state did not update both entry points: ${JSON.stringify({ local, shared })}`,
        );
      }
    }

    if (path === '/hybrid-navigation/') {
      await page.getByRole('link', { name: 'Async profile' }).click();
      await page.getByRole('heading', { name: 'Async profile' }).waitFor();

      const profileTitle = await page.title();

      if (profileTitle !== 'Async profile — hybrid-navigation — domjuggler') {
        throw new Error(
          `hybrid-navigation did not update the profile title: ${JSON.stringify(profileTitle)}`,
        );
      }

      await page.getByRole('link', { name: 'Home' }).click();
      await page
        .locator('#lifecycle-log li')
        .filter({
          hasText: 'Disposed profile route and aborted its request.',
        })
        .waitFor();

      const homeTitle = await page.title();

      if (homeTitle !== 'Home — hybrid-navigation — domjuggler') {
        throw new Error(
          `hybrid-navigation did not restore the home title: ${JSON.stringify(homeTitle)}`,
        );
      }

      const events = await page.locator('#lifecycle-log li').allTextContents();

      if (
        !events.includes('Disposed profile route and aborted its request.') ||
        events.includes('Profile request completed.')
      ) {
        throw new Error(
          `hybrid-navigation did not preserve cancellation ordering: ${JSON.stringify(events)}`,
        );
      }

      // Leaving mid-request must not strand busy state on the shared route
      // container: the profile binds aria-busy to DOM it owns, which the route
      // swap discards. Binding it on #route-view instead would leave
      // aria-busy="true" behind for every later route.
      const busyAfterCancel = await page
        .locator('#route-view')
        .getAttribute('aria-busy');

      if (busyAfterCancel !== null) {
        throw new Error(
          `hybrid-navigation left stale busy state on the route container after cancelling: ${JSON.stringify(busyAfterCancel)}`,
        );
      }

      // Gallery route: islands hydrate inside the route view and are
      // disposed with the route on partial navigation.
      await page.getByRole('link', { name: 'Gallery' }).click();
      const likeButton = page.locator('button[data-like]:not([disabled])');
      await likeButton.first().waitFor();

      const busyOnGallery = await page
        .locator('#route-view')
        .getAttribute('aria-busy');

      if (busyOnGallery !== null) {
        throw new Error(
          `hybrid-navigation carried stale busy state into the gallery route: ${JSON.stringify(busyOnGallery)}`,
        );
      }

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

      // Every assertion above navigates by clicking a link, which the example
      // handles in its own click listener. Only the Back/Forward buttons
      // exercise the popstate listener, so without this the example could
      // stop restoring routes from history and nothing would notice.
      await page.goBack();
      await page.getByRole('heading', { name: 'Gallery' }).waitFor();

      const backTitle = await page.title();

      if (backTitle !== 'Gallery — hybrid-navigation — domjuggler') {
        throw new Error(
          `hybrid-navigation did not restore the gallery route on history back: ${JSON.stringify(backTitle)}`,
        );
      }

      // A route restored from history must be fully live again, not just
      // rendered: its islands hydrate as a fresh generation.
      const restoredLike = page.locator('button[data-like]:not([disabled])');
      await restoredLike.first().waitFor();
      await restoredLike.first().click();

      const restoredCount = await page
        .locator('[data-like-count]')
        .first()
        .textContent();

      if (restoredCount?.trim() !== '1') {
        throw new Error(
          `hybrid-navigation gallery island did not rehydrate after history back: ${JSON.stringify(restoredCount)}`,
        );
      }

      await page.goForward();
      await page.getByRole('heading', { name: 'Home' }).waitFor();

      const forwardTitle = await page.title();

      if (forwardTitle !== 'Home — hybrid-navigation — domjuggler') {
        throw new Error(
          `hybrid-navigation did not restore the home route on history forward: ${JSON.stringify(forwardTitle)}`,
        );
      }
    }

    if (path === '/split-dist/') {
      const increment = page.getByRole('button', { name: '+1' });
      await increment.click();

      const count = page.locator('[data-count]');

      if ((await count.textContent()) !== '1') {
        throw new Error(
          'split dist entries did not update through core and DOM imports.',
        );
      }

      await page.getByRole('button', { name: 'Dispose' }).click();
      await increment.click();

      if ((await count.textContent()) !== '1') {
        throw new Error(
          'split dist entries did not stop updating after scope disposal.',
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
