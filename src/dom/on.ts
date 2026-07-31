import { onCleanup } from '../core/cleanup.js';
import type { Cleanup } from '../core/types.js';

type EventMapFor<Target extends EventTarget> = Target extends Window
  ? WindowEventMap
  : Target extends Document
    ? DocumentEventMap
    : Target extends SVGElement
      ? SVGElementEventMap
      : Target extends HTMLElement
        ? HTMLElementEventMap
        : Record<string, Event>;

type EventHandler<Target extends EventTarget, EventType> = (
  this: Target,
  event: EventType,
) => unknown;

/**
 * Attaches a DOM event listener and returns a cleanup function that removes
 * it. Inside an owner scope such as `enhance()`, removal is registered
 * automatically. Outside a scope, keep and call the returned cleanup
 * yourself.
 * Native event names infer their DOM event type and listener `this` target;
 * arbitrary event names and generic `EventTarget` instances receive the base
 * `Event` type.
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
export function on<
  Target extends EventTarget,
  Type extends keyof EventMapFor<Target> & string,
>(
  target: Target,
  type: Type,
  handler: EventHandler<Target, EventMapFor<Target>[Type]>,
  options?: AddEventListenerOptions | boolean,
): Cleanup;
export function on(
  target: EventTarget,
  type: string,
  handler: EventListenerOrEventListenerObject,
  options?: AddEventListenerOptions | boolean,
): Cleanup;
export function on(
  target: EventTarget,
  type: string,
  handler: unknown,
  options?: AddEventListenerOptions | boolean,
): Cleanup {
  const listener = handler as EventListenerOrEventListenerObject;

  target.addEventListener(type, listener, options);
  const capture =
    typeof options === 'boolean' ? options : (options?.capture ?? false);
  const cleanup = () => {
    target.removeEventListener(type, listener, capture);
  };

  onCleanup(cleanup);

  return cleanup;
}
