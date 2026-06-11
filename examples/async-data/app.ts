import { signal } from 'domjuggler/core';
import { enhance, on, prop, text, when } from 'domjuggler/dom';

interface User {
  name: string;
  email: string;
}

type Status = 'idle' | 'loading' | 'error' | 'loaded';

// Stand-in for a real fetch() so the example is offline-friendly and the error
// path is easy to trigger. Swap this for fetch() in a real app.
function fetchUser(shouldFail: boolean): Promise<User> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (shouldFail) {
        reject(new Error('Server returned 500'));
        return;
      }
      resolve({ name: 'Ada Lovelace', email: 'ada@example.com' });
    }, 800);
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
      return;
    }

    async function load(): Promise<void> {
      setStatus('loading');
      try {
        const data = await fetchUser(failToggle?.checked ?? false);
        setUser(data);
        setStatus('loaded');
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'Unknown error');
        setStatus('error');
      }
    }

    // Disable the trigger while a request is in flight (also prevents overlap).
    prop(loadButton, 'disabled', () => status() === 'loading');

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
