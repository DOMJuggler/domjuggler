// Entry point #2. A completely separate <script type="module"> tag that never
// references entry #1, yet sees its updates because both import the same store.
import { enhance, text } from 'domjuggler/dom';
import { count } from './counter-store.ts';

const root = document.querySelector('[data-counter-readout]');

if (root) {
  enhance(root, (scope) => {
    const label = scope.querySelector('[data-total]');

    if (!label) {
      throw new Error('[data-counter-readout] needs [data-total] inside it.');
    }

    text(label, () => `Total is ${count()}`);
  });
}
