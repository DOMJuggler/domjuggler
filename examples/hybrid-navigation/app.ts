import { onCleanup, signal } from 'domjuggler/core';
import { attr, enhance, mount, on, text } from 'domjuggler/dom';
import { createIslandRuntime } from 'domjuggler/islands';

type Route = 'home' | 'profile' | 'gallery';

const ROUTE_TITLES: Record<Route, string> = {
  gallery: 'Gallery',
  home: 'Home',
  profile: 'Async profile',
};

interface Profile {
  name: string;
  role: string;
}

function currentRoute(): Route {
  const value = new URL(window.location.href).searchParams.get('route');

  return value === 'profile' || value === 'gallery' ? value : 'home';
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
    'abort the request. The gallery route owns islands that dispose with it.';

  root.append(heading, copy);
}

function appendProfile(root: Element, report: (message: string) => void): void {
  const [message, setMessage] = signal('Loading profile…');
  const [busy, setBusy] = signal(true);
  const controller = new AbortController();
  let requestPending = true;

  // Bind route state to DOM this route creates, never to the shared container.
  // `attr()` cleanup stops the binding but deliberately leaves the last value
  // written — teardown must not wipe markup it did not author. Binding
  // `aria-busy` on `root` would therefore strand `aria-busy="true"` on
  // #route-view when you leave mid-request, and every later route would inherit
  // it. A panel this route owns is discarded with the route, taking the
  // attribute with it.
  const panel = document.createElement('section');

  const heading = document.createElement('h2');
  heading.textContent = 'Async profile';

  const status = document.createElement('p');
  status.setAttribute('role', 'status');

  panel.append(heading, status);
  root.append(panel);

  text(status, message);
  attr(panel, 'aria-busy', () => (busy() ? 'true' : 'false'));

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

      // Any other failure that lands after the route was left is stale too.
      if (controller.signal.aborted) {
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

  return enhance(element, () => {
    const countEl = element.querySelector('[data-like-count]');
    const button = element.querySelector<HTMLButtonElement>('[data-like]');

    if (!countEl || !button) {
      throw new Error(
        'The like island needs [data-like-count] and [data-like] inside it.',
      );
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

const shell = document.querySelector('#shell');

if (shell) {
  enhance(shell, () => {
    const routeView = shell.querySelector('#route-view');
    const lifecycleLog = shell.querySelector('#lifecycle-log');
    const routeLinks =
      shell.querySelectorAll<HTMLAnchorElement>('[data-route]');

    if (!routeView || !lifecycleLog) {
      throw new Error('#shell needs #route-view and #lifecycle-log inside it.');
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

      disposeRoute = mount(routeView, () => {
        report(`Mounted ${route} route.`);

        if (route === 'profile') {
          appendProfile(routeView, report);
        } else if (route === 'gallery') {
          appendGallery(routeView, report);
        } else {
          appendHome(routeView);
        }
      });
    };

    on(shell, 'click', (event) => {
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
