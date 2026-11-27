import { onCleanup, signal } from 'domjuggler/core';
import { enhance, on, text } from 'domjuggler/dom';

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

// The island element arrives with useful server-rendered content: a readable
// count and a disabled button. enhance() binds those existing nodes in place —
// nothing is cleared, there is no layout shift, and the markup stays
// meaningful if JavaScript never runs. The returned cleanup runs when the
// island is disposed.
export function init(element: Element, props: unknown) {
  const [count, setCount] = signal(startCount(props));

  return enhance(element, () => {
    const countEl = element.querySelector('[data-count]');
    const button = element.querySelector<HTMLButtonElement>('[data-increment]');

    // A failing init() reaches the runtime's onError with this message.
    if (!countEl || !button) {
      throw new Error(
        'The counter island needs [data-count] and [data-increment] inside it.',
      );
    }

    // The server ships the button disabled; hydration arms it, and disposal
    // returns it to its pre-hydration state.
    button.disabled = false;
    onCleanup(() => {
      button.disabled = true;
    });

    text(countEl, count);
    on(button, 'click', () => setCount((value) => value + 1));
  });
}
