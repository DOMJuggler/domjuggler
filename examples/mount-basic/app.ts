import { signal } from 'domjuggler/core';
import { mount, on, text } from 'domjuggler/dom';

interface Seed {
  name: string;
  count: number;
}

// 1. Read the seed data the server left in the HTML.
function readSeed(): Seed {
  const element = document.querySelector('#seed-data');
  try {
    return JSON.parse(element?.textContent ?? '');
  } catch {
    return { name: 'world', count: 0 };
  }
}

// 2. A small "component": it builds its own DOM, wires reactivity, and returns
//    a node to inject. Its effects/listeners are owned by whatever mount() or
//    enhance() scope it is created inside, so they are cleaned up with it.
function createCounterCard(label: string, initial: number): HTMLElement {
  const [count, setCount] = signal(initial);

  const card = document.createElement('div');
  card.innerHTML = `
    <p>Hello <strong></strong> — your saved count was ${initial}.</p>
    <button type="button">Count: <span></span></button>
  `;

  const name = card.querySelector('strong');
  const button = card.querySelector('button');
  const readout = card.querySelector('span');

  if (name && button && readout) {
    text(name, label); // static string — one-shot write
    text(readout, count); // accessor — reactive binding
    on(button, 'click', () => setCount((value) => value + 1));
  }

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
