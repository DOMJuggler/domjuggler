import { signal } from 'domjuggler/core';
import { mount, on, text } from 'domjuggler/dom';

// This log fires only when the module is actually downloaded and evaluated —
// i.e. as the island nears the viewport (islands.ts starts `visible` hydration
// 200px early). Watch the Network tab and the console: neither shows this
// module until then.
console.info('[lazy-panel] module loaded at', new Date().toLocaleTimeString());

export function init(element: Element) {
  const [clicks, setClicks] = signal(0);

  return mount(element, (root) => {
    const info = document.createElement('p');
    const fetchedAt = document.createElement('strong');
    info.append('Loaded on scroll — fetched at ', fetchedAt);

    const button = document.createElement('button');
    const count = document.createElement('span');
    button.type = 'button';
    button.append('Clicked ', count, ' times');

    root.append(info, button);

    fetchedAt.textContent = new Date().toLocaleTimeString();

    text(count, clicks);
    on(button, 'click', () => setClicks((value) => value + 1));
  });
}
