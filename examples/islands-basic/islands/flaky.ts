import { enhance, text } from 'domjuggler/dom';

// Module-level state persists across hydration attempts because the module is
// downloaded and evaluated only once.
let attempts = 0;

// Fails on the first attempt — by design — so the page can demonstrate
// visible error handling and retry: a failed attempt leaves the island
// untracked, and hydrating again simply tries again.
export function init(element: Element) {
  attempts += 1;

  if (attempts === 1) {
    throw new Error(
      'The flaky island failed on its first attempt (by design).',
    );
  }

  return enhance(element, (root) => {
    const note = root.querySelector('[data-flaky-note]');

    if (note) {
      text(note, `Recovered on attempt ${attempts}.`);
    }
  });
}
