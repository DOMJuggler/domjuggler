import { signal } from 'domjuggler/core';
import { enhance, on, text } from 'domjuggler/dom';

const root = document.querySelector('[data-counter]');

// A page without a counter simply has nothing to enhance.
if (root) {
  // enhance() attaches behavior to the existing server-rendered DOM without
  // clearing or rebuilding it. The returned cleanup() would stop all reactive
  // work and remove listeners.
  enhance(root, (scope) => {
    const label = scope.querySelector('[data-count]');
    const button = scope.querySelector('[data-increment]');

    // The counter is on the page but its markup is incomplete: say which part
    // is missing instead of leaving a widget that silently does nothing.
    if (!label || !button) {
      throw new Error(
        '[data-counter] needs [data-count] and [data-increment] inside it.',
      );
    }

    // Start from the count the server rendered, so the markup stays the
    // source of truth. Read it before binding: text() writes immediately.
    const [count, setCount] = signal(Number(label.textContent));

    text(label, count);
    on(button, 'click', () => setCount((value) => value + 1));
  });
}
