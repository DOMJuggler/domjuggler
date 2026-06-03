import { signal } from 'domjuggler/core';
import { mount, on, text } from 'domjuggler/dom';

// Props arrive from data-props JSON, so they are `unknown` until validated.
function startCount(props: unknown): number {
  if (props && typeof props === 'object' && 'start' in props) {
    const value = (props as Record<string, unknown>).start;
    if (typeof value === 'number') {
      return value;
    }
  }
  return 0;
}

// An island module owns its element: mount() clears it, renders, and the
// returned cleanup runs when the island is disposed.
export function init(element: Element, props: unknown) {
  const [count, setCount] = signal(startCount(props));

  return mount(element, (root) => {
    root.innerHTML = `<button type="button">Count: <span></span></button>`;

    const button = root.querySelector('button');
    const label = root.querySelector('span');

    if (!button || !label) {
      return;
    }

    text(label, count);
    on(button, 'click', () => setCount((value) => value + 1));
  });
}
