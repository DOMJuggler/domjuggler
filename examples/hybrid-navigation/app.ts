import { onCleanup, signal } from 'domjuggler/core';
import { attr, enhance, mount, on, text } from 'domjuggler/dom';
import { createIslandRuntime } from 'domjuggler/islands';

type Route = 'home' | 'profile' | 'gallery' | 'unstable';

const ROUTE_TITLES: Record<Route, string> = {
  gallery: 'Gallery',
  home: 'Home',
  profile: 'Async profile',
  unstable: 'Unstable',
};

interface Profile {
  name: string;
  role: string;
}

function currentRoute(): Route {
  const value = new URL(window.location.href).searchParams.get('route');

  return value === 'profile' || value === 'gallery' || value === 'unstable'
    ? value
    : 'home';
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Offline-friendly stand-in for fetch(). The AbortSignal behavior is the same
// pattern a real route-scoped request should use.
function loadProfile(signal: AbortSignal): Promise<Profile> {
  return new Promise((resolve, reject) => {
    const abort = (): void => {
      window.clearTimeout(timeoutId);
      reject(new DOMException('Profile request aborted.', 'AbortError'));
    };

    const timeoutId = window.setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve({ name: 'Ada Lovelace', role: 'Route lifecycle tester' });
    }, 3000);

    if (signal.aborted) {
      abort();
      return;
    }

    signal.addEventListener('abort', abort, { once: true });
  });
}

function appendHome(root: ParentNode): void {
  const heading = document.createElement('h2');
  heading.textContent = 'Home';

  const copy = document.createElement('p');
  copy.textContent =
    'Visit the async profile and leave before it loads to see route cleanup ' +
    'abort the request. The gallery route owns islands that dispose with it, ' +
    'and the unstable route demonstrates failure recovery.';

  root.append(heading, copy);
}

function appendProfile(root: Element, report: (message: string) => void): void {
  const [message, setMessage] = signal('Loading profile…');
  const [busy, setBusy] = signal(true);
  const controller = new AbortController();
  let requestPending = true;

  const heading = document.createElement('h2');
  heading.textContent = 'Async profile';

  const status = document.createElement('p');
  status.setAttribute('role', 'status');

  root.append(heading, status);

  text(status, message);
  attr(root, 'aria-busy', () => (busy() ? 'true' : 'false'));

  onCleanup(() => {
    controller.abort();
    report(
      requestPending
        ? 'Disposed profile route and aborted its request.'
        : 'Disposed the loaded profile route.',
    );
  });

  void loadProfile(controller.signal)
    .then((profile) => {
      requestPending = false;

      if (controller.signal.aborted) {
        return;
      }

      setMessage(`${profile.name} — ${profile.role}`);
      setBusy(false);
      report('Profile request completed.');
    })
    .catch((error: unknown) => {
      requestPending = false;

      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }

      setMessage(
        error instanceof Error ? error.message : 'Profile request failed.',
      );
      setBusy(false);
      report('Profile request failed.');
    });
}

// A tiny route-local island. The resolver returns an already-resolved module —
// route islands need no network fetch of their own.
function likeIslandInit(element: Element) {
  const [likes, setLikes] = signal(0);

  return enhance(element, (root) => {
    const countEl = root.querySelector('[data-like-count]');
    const button = root.querySelector<HTMLButtonElement>('[data-like]');

    if (!countEl || !button) {
      return;
    }

    button.disabled = false;
    text(countEl, likes);
    on(button, 'click', () => setLikes((value) => value + 1));
  });
}

const islands = createIslandRuntime({
  resolve: (name) => {
    if (name === 'like') {
      return Promise.resolve({ init: likeIslandInit });
    }

    throw new Error(`Unknown island: ${name}`);
  },
});

// Builds one like-card island element with its fallback markup.
function createLikeCard(label: string): HTMLElement {
  const card = document.createElement('div');
  card.setAttribute('data-island', 'like');

  const line = document.createElement('p');
  line.setAttribute('role', 'status');

  const count = document.createElement('span');
  count.setAttribute('data-like-count', '');
  count.textContent = '0';
  line.append(`${label} likes: `, count);

  const button = document.createElement('button');
  button.type = 'button';
  button.disabled = true;
  button.setAttribute('data-like', '');
  button.textContent = 'Like';

  card.append(line, button);
  return card;
}

function appendGallery(root: Element, report: (message: string) => void): void {
  const heading = document.createElement('h2');
  heading.textContent = 'Gallery';

  const copy = document.createElement('p');
  copy.textContent =
    'These cards are islands scanned inside the route view. Leaving the ' +
    'route disposes them with it — no island survives partial navigation.';

  root.append(
    heading,
    copy,
    createLikeCard('Photo A'),
    createLikeCard('Photo B'),
  );

  // Scan only this route's subtree and tie the islands to the route owner:
  // when the route unmounts, its islands are disposed in the same teardown.
  const disposeIslands = islands.scan(root);

  onCleanup(() => {
    disposeIslands();
    report('Disposed gallery islands with their route.');
  });
}

// Fails on its first render — by design — so the shell can demonstrate
// recovery from a route render error. Module-level state persists across
// attempts.
let unstableAttempts = 0;

function appendUnstable(
  root: Element,
  report: (message: string) => void,
  reloadRoute: () => void,
): void {
  unstableAttempts += 1;

  if (unstableAttempts === 1) {
    throw new Error('The unstable route failed to render (by design).');
  }

  const heading = document.createElement('h2');
  heading.textContent = 'Unstable';

  const copy = document.createElement('p');
  copy.textContent =
    `Rendered on attempt ${unstableAttempts}. A throwing effect disposes ` +
    'permanently; recovery means disposing the route and mounting it again.';

  const readout = document.createElement('p');
  readout.setAttribute('role', 'status');

  const [value, setValue] = signal(1);

  text(readout, () => {
    const current = value();

    if (current < 0) {
      throw new Error('The readout effect rejected a negative value.');
    }

    return `Readout value: ${current}`;
  });

  const poke = document.createElement('button');
  poke.type = 'button';
  poke.textContent = 'Set value to −1 (breaks the readout effect)';

  const reload = document.createElement('button');
  reload.type = 'button';
  reload.textContent = 'Reload route';

  root.append(heading, copy, readout, poke, ' ', reload);

  on(poke, 'click', () => {
    try {
      setValue(-1);
    } catch (error) {
      // The write that triggered the failing effect receives the error; the
      // effect (and its binding) is now disposed and will not revive.
      report(
        `Effect failed: ${describeError(error)} The readout stopped ` +
          'reacting — reload the route to recover.',
      );
    }
  });

  on(reload, 'click', () => reloadRoute());
}

const shell = document.querySelector('#shell');

if (shell) {
  enhance(shell, (root) => {
    const routeView = root.querySelector('#route-view');
    const lifecycleLog = root.querySelector('#lifecycle-log');
    const routeLinks = root.querySelectorAll<HTMLAnchorElement>('[data-route]');

    if (!routeView || !lifecycleLog) {
      return;
    }

    let disposeRoute = (): void => {};
    const report = (message: string): void => {
      const item = document.createElement('li');
      item.textContent = message;
      lifecycleLog.append(item);
    };

    const renderRoute = (): void => {
      // mount() clears DOM; it does not know about the previous mount's owner.
      // Dispose first so route effects, listeners, and requests cannot leak.
      disposeRoute();

      const route = currentRoute();
      document.title = `${ROUTE_TITLES[route]} — hybrid-navigation — domjuggler`;

      for (const link of routeLinks) {
        attr(
          link,
          'aria-current',
          link.dataset.route === route ? 'page' : null,
        );
      }

      try {
        disposeRoute = mount(routeView, (routeRoot) => {
          report(`Mounted ${route} route.`);

          if (route === 'profile') {
            appendProfile(routeRoot, report);
          } else if (route === 'gallery') {
            appendGallery(routeRoot, report);
          } else if (route === 'unstable') {
            appendUnstable(routeRoot, report, renderRoute);
          } else {
            appendHome(routeRoot);
          }
        });
      } catch (error) {
        // mount() already disposed the partial scope and rethrew; the cleared
        // container is not restored (documented). Render a plain fallback and
        // offer a retry that simply mounts the route again.
        disposeRoute = () => {};
        report(`Route "${route}" failed to render: ${describeError(error)}`);

        const notice = document.createElement('p');
        notice.setAttribute('role', 'alert');
        notice.textContent = `This route failed to render: ${describeError(error)}`;

        const retry = document.createElement('button');
        retry.type = 'button';
        retry.textContent = 'Try again';
        // The fallback is plain unowned DOM; the next mount() clears it, so
        // the listener's lifetime is exactly the fallback's lifetime.
        retry.addEventListener('click', () => renderRoute());

        routeView.append(notice, retry);
      }
    };

    on(root, 'click', (event) => {
      if (
        !(event instanceof MouseEvent) ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target;

      if (!(target instanceof Element)) {
        return;
      }

      const link = target.closest<HTMLAnchorElement>('a[data-route]');

      if (!link || link.origin !== window.location.origin) {
        return;
      }

      event.preventDefault();
      window.history.pushState(null, '', link.href);
      renderRoute();
    });

    on(window, 'popstate', renderRoute);
    onCleanup(() => disposeRoute());

    renderRoute();
  });
}
