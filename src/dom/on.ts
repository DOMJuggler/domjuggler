import { onCleanup } from '../core/cleanup.js';
import type { Cleanup } from '../core/types.js';
import { assertCurrentOwnerActive } from '../internal/owner.js';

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
 * Attaches a DOM event listener and returns a cleanup that removes it. Inside
 * an owner scope such as `enhance()`, that removal is registered automatically;
 * outside one, keep and call the cleanup yourself.
 *
 * Native event names infer their DOM event type and listener `this` target;
 * arbitrary names and generic `EventTarget` instances get the base `Event`.
 *
 * @param target - The event target to listen on.
 * @param type - The event type, e.g. `'click'`.
 * @param handler - The listener invoked for matching events.
 * @param options - Standard `addEventListener` options.
 * @returns A cleanup that removes the listener.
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

  assertCurrentOwnerActive();
  target.addEventListener(type, listener, options);

  // Removal arguments live in a mutable shell the cleanup empties on first run.
  // Captured directly, a retained handle would pin the target element and the
  // listener — plus everything it closed over — after removal.
  const cleanup = removeListenerFor({
    capture:
      typeof options === 'boolean' ? options : (options?.capture ?? false),
    listener,
    target,
    type,
  });

  try {
    onCleanup(cleanup);
  } catch (error) {
    // A custom EventTarget can synchronously dispose the ambient owner from
    // addEventListener(). Roll back the already-attached listener while
    // preserving the ownership error that made registration fail.
    try {
      cleanup();
    } catch {
      // Preserve the registration error over rollback failures.
    }
    throw error;
  }

  return cleanup;
}

interface ListenerState {
  capture: boolean;
  listener: EventListenerOrEventListenerObject | null;
  target: EventTarget | null;
  type: string;
}

// Module-scope factory so the returned cleanup's scope chain holds only the
// state shell, which it clears as it removes the listener.
function removeListenerFor(state: ListenerState): Cleanup {
  return () => {
    const { capture, listener, target, type } = state;

    state.listener = null;
    state.target = null;

    if (target && listener) {
      target.removeEventListener(type, listener, capture);
    }
  };
}
