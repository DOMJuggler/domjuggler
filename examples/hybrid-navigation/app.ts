import { onCleanup, signal } from 'domjuggler/core';
import { attr, enhance, mount, on, text } from 'domjuggler/dom';

type Route = 'home' | 'profile';

interface Profile {
  name: string;
  role: string;
}

function currentRoute(): Route {
  return new URL(window.location.href).searchParams.get('route') === 'profile'
    ? 'profile'
    : 'home';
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
    'Navigate to the async profile, then leave before it loads to see route cleanup abort the request.';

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

      for (const link of routeLinks) {
        attr(
          link,
          'aria-current',
          link.dataset.route === route ? 'page' : null,
        );
      }

      disposeRoute = mount(routeView, (routeRoot) => {
        report(`Mounted ${route} route.`);

        if (route === 'profile') {
          appendProfile(routeRoot, report);
        } else {
          appendHome(routeRoot);
        }
      });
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
