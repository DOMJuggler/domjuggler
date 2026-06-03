import { signal } from 'domjuggler/core';
import { enhance, on, text } from 'domjuggler/dom';

const root = document.querySelector('[data-counter]');

if (root) {
  const [count, setCount] = signal(0);

  // enhance() attaches behavior to the existing server-rendered DOM without
  // clearing or rebuilding it. The returned cleanup() would stop all reactive
  // work and remove listeners.
  enhance(root, (scope) => {
    const label = scope.querySelector('[data-count]');
    const button = scope.querySelector('[data-increment]');

    if (!label || !button) {
      return;
    }

    text(label, count);
    on(button, 'click', () => setCount((value) => value + 1));
  });
}
