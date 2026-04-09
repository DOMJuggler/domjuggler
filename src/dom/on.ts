import type { Cleanup } from '../core/types.js';

// Attaches a DOM event listener and returns a cleanup function that removes it.
// This pairs naturally with effect() or onCleanup() — call the returned
// function to stop listening, preventing memory leaks from stale handlers.
export function on(
  target: EventTarget,
  type: string,
  handler: EventListenerOrEventListenerObject,
  options?: AddEventListenerOptions | boolean,
): Cleanup {
  target.addEventListener(type, handler, options);

  return () => {
    target.removeEventListener(type, handler, options);
  };
}
