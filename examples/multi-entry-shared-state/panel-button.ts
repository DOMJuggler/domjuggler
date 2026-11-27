// Entry point #1. Loaded by its own <script type="module"> tag.
import { enhance, on, text } from 'domjuggler/dom';
import { count, setCount } from './counter-store.ts';

const root = document.querySelector('[data-counter-button]');

if (root) {
  enhance(root, () => {
    const label = root.querySelector('[data-count]');
    const button = root.querySelector('[data-increment]');

    if (!label || !button) {
      throw new Error(
        '[data-counter-button] needs [data-count] and [data-increment] inside it.',
      );
    }

    text(label, count);
    on(button, 'click', () => setCount((value) => value + 1));
  });
}
