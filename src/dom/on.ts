import { onCleanup } from '../core/cleanup.js';
import type { Cleanup } from '../core/types.js';

/**
 * Attaches a DOM event listener and returns a cleanup function that removes
 * it. Inside an owner scope such as `enhance()`, removal is registered
 * automatically. Outside a scope, keep and call the returned cleanup
 * yourself.
 *
 * @param target - The event target to listen on.
 * @param type - The event type, e.g. `'click'`.
 * @param handler - The listener invoked for matching events.
 * @param options - Standard `addEventListener` options.
 * @returns A cleanup that removes the listener.
 *
 * @example
 * ```ts
 * enhance(form, (scope) => {
 *   on(scope, 'submit', (event) => event.preventDefault());
 * });
 * ```
 */
export function on(
  target: EventTarget,
  type: string,
  handler: EventListenerOrEventListenerObject,
  options?: AddEventListenerOptions | boolean,
): Cleanup {
  target.addEventListener(type, handler, options);
  const capture =
    typeof options === 'boolean' ? options : (options?.capture ?? false);

  const cleanup = () => {
    target.removeEventListener(type, handler, capture);
  };

  onCleanup(cleanup);

  return cleanup;
}
