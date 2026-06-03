import { signal } from 'domjuggler/core';
import { mount, on, text } from 'domjuggler/dom';

// This log fires only when the module is actually downloaded and evaluated —
// i.e. the moment the island scrolls into view. Watch the Network tab and the
// console: neither shows this module until then.
console.info('[lazy-panel] module loaded at', new Date().toLocaleTimeString());

export function init(element: Element) {
  const [clicks, setClicks] = signal(0);

  return mount(element, (root) => {
    root.innerHTML = `
      <p>Loaded on scroll — fetched at <strong></strong></p>
      <button type="button">Clicked <span></span> times</button>
    `;

    const fetchedAt = root.querySelector('strong');
    const button = root.querySelector('button');
    const count = root.querySelector('span');

    if (!fetchedAt || !button || !count) {
      return;
    }

    fetchedAt.textContent = new Date().toLocaleTimeString();

    text(count, clicks);
    on(button, 'click', () => setClicks((value) => value + 1));
  });
}
