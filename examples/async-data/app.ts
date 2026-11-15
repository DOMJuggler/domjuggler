import { onCleanup, signal } from 'domjuggler/core';
import { attr, enhance, on, prop, text, when } from 'domjuggler/dom';

interface User {
  name: string;
  email: string;
}

type Status = 'idle' | 'loading' | 'error' | 'loaded';

// Stand-in for a real fetch() so the example is offline-friendly and the error
// path is easy to trigger. It honors AbortSignal the same way fetch() does —
// swap in fetch(url, { signal }) in a real app.
function fetchUser(
  shouldFail: boolean,
  abortSignal: AbortSignal,
): Promise<User> {
  return new Promise((resolve, reject) => {
    const abort = (): void => {
      window.clearTimeout(timeoutId);
      reject(new DOMException('The user request was aborted.', 'AbortError'));
    };

    const timeoutId = window.setTimeout(() => {
      abortSignal.removeEventListener('abort', abort);

      if (shouldFail) {
        reject(new Error('Server returned 500'));
        return;
      }

      resolve({ name: 'Ada Lovelace', email: 'ada@example.com' });
    }, 800);

    if (abortSignal.aborted) {
      abort();
      return;
    }

    abortSignal.addEventListener('abort', abort, { once: true });
  });
}

const [status, setStatus] = signal<Status>('idle');
const [user, setUser] = signal<User | null>(null);
const [error, setError] = signal('');

const app = document.querySelector('#app');

if (app) {
  enhance(app, (root) => {
    const loadButton = root.querySelector<HTMLButtonElement>('#load');
    const failToggle = root.querySelector<HTMLInputElement>('#fail');
    const output = root.querySelector('#output');

    if (!loadButton || !failToggle || !output) {
      throw new Error('#app needs #load, #fail, and #output inside it.');
    }

    // Owned cancellation: the controller lives in the synchronous setup and
    // the abort is registered with onCleanup() before any request exists, so
    // disposing this scope aborts whatever request is in flight.
    let controller: AbortController | null = null;
    onCleanup(() => controller?.abort());

    async function load(): Promise<void> {
      // One request at a time: a new load cancels the previous one.
      controller?.abort();
      controller = new AbortController();
      const { signal: abortSignal } = controller;

      setStatus('loading');

      try {
        const data = await fetchUser(failToggle?.checked ?? false, abortSignal);

        // Stale-result guard: a request aborted while awaiting must not win.
        if (abortSignal.aborted) {
          return;
        }

        setUser(data);
        setStatus('loaded');
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === 'AbortError') {
          return; // expected: superseded by a newer request or disposed
        }

        if (abortSignal.aborted) {
          return;
        }

        setError(caught instanceof Error ? caught.message : 'Unknown error');
        setStatus('error');
      }
    }

    // Disable the trigger while a request is in flight (also prevents overlap)
    // and mirror the busy state for assistive technology.
    prop(loadButton, 'disabled', () => status() === 'loading');
    attr(output, 'aria-busy', () =>
      status() === 'loading' ? 'true' : 'false',
    );

    on(loadButton, 'click', () => {
      void load();
    });

    // One when() per status. Only one region is active at a time; each owns its
    // DOM between comment anchors and tears down when its branch deactivates.
    when(
      output,
      () => status() === 'loading',
      () => {
        const node = document.createElement('p');
        node.textContent = 'Loading…';
        return node;
      },
    );

    when(
      output,
      () => status() === 'error',
      () => {
        const node = document.createElement('p');
        node.className = 'error';
        node.append('Failed: ');
        const detail = document.createElement('span');
        text(detail, error); // reactive — reflects the captured message
        node.append(detail, ' — press Load to retry.');
        return node;
      },
    );

    when(
      output,
      () => status() === 'loaded',
      () => {
        const card = document.createElement('div');

        const namePara = document.createElement('p');
        const name = document.createElement('strong');
        name.className = 'name';
        namePara.append(name);

        const email = document.createElement('p');
        email.className = 'email';

        card.append(namePara, email);

        text(name, () => user()?.name ?? '');
        text(email, () => user()?.email ?? '');
        return card;
      },
    );
  });
}
