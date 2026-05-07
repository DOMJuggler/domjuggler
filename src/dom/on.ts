import { onCleanup } from '../core/cleanup.js';
import type { Cleanup } from '../core/types.js';

// Attaches a DOM event listener and returns a cleanup function that removes it.
// Inside an owner scope such as enhance(), removal is registered automatically.
// Outside a scope, keep and call the returned cleanup yourself.
export function on(
  target: EventTarget,
  type: string,
  handler: EventListenerOrEventListenerObject,
  options?: AddEventListenerOptions | boolean,
): Cleanup {
  target.addEventListener(type, handler, options);

  const cleanup = () => {
    target.removeEventListener(type, handler, options);
  };

  onCleanup(cleanup);

  return cleanup;
}
