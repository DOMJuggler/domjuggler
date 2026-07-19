import { signal } from 'domjuggler/core';
import { mount, on, text } from 'domjuggler/dom';

interface Seed {
  name: string;
  count: number;
}

function isSeed(value: unknown): value is Seed {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const seed = value as Record<string, unknown>;
  return (
    typeof seed.name === 'string' &&
    typeof seed.count === 'number' &&
    Number.isFinite(seed.count)
  );
}

// 1. Read the seed data the server left in the HTML.
function readSeed(): Seed {
  const element = document.querySelector('#seed-data');
  try {
    const parsed: unknown = JSON.parse(element?.textContent ?? '');
    return isSeed(parsed) ? parsed : { name: 'world', count: 0 };
  } catch {
    return { name: 'world', count: 0 };
  }
}

// 2. A small "component": it builds its own DOM, wires reactivity, and returns
//    a node to inject. Its effects/listeners are owned by whatever mount() or
//    enhance() scope it is created inside, so they are cleaned up with it.
function createCounterCard(label: string, initial: number): HTMLElement {
  const [count, setCount] = signal(initial);

  // Built with real nodes: domjuggler has no HTML-string rendering path, so
  // client-owned structure comes from createElement (or a cloned <template>).
  const card = document.createElement('div');

  const greeting = document.createElement('p');
  const name = document.createElement('strong');
  greeting.append('Hello ', name, ` — your saved count was ${initial}.`);

  // The readout is a status region so assistive technology announces count
  // changes; the button keeps a stable label.
  const readoutLine = document.createElement('p');
  const readout = document.createElement('span');
  readoutLine.setAttribute('role', 'status');
  readoutLine.append('Count: ', readout);

  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = '+1';

  card.append(greeting, readoutLine, button);

  text(name, label); // static string — one-shot write
  text(readout, count); // accessor — reactive binding
  on(button, 'click', () => setCount((value) => value + 1));

  return card;
}

const seed = readSeed();
const app = document.querySelector('#app');

if (app) {
  // 3. mount() owns the container: it clears any existing children, then runs
  //    setup. Here we inject a client-built component seeded from the HTML data.
  mount(app, (root) => {
    root.append(createCounterCard(seed.name, seed.count));
  });
}
