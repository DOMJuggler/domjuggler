import { onCleanup } from '../core/cleanup.js';
import type { Cleanup } from '../core/types.js';
import { runInNeutralContext } from '../internal/execution-context.js';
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
 * Each call registers its own listener, so scopes that share a handler never
 * remove each other's listener, and a shared handler runs once per call.
 * `removeEventListener()` with the original handler does not match it.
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
  assertCurrentOwnerActive();

  // A listener of this call's own. The DOM keeps one registration per type,
  // listener, and capture flag, so registering the handler itself would leave
  // two scopes that share it holding a single listener, and whichever cleanup
  // ran first would remove it from the other.
  const listener = listenerFor(handler as EventListenerOrEventListenerObject);
  target.addEventListener(type, listener, options);

  // Removal arguments live in a mutable shell the cleanup empties on first run.
  // Captured directly, a retained handle would pin the target element and the
  // listener — plus everything it closed over — after removal. No capture flag
  // is kept: addEventListener() is the only reader of `options`, so a getter or
  // a target that changes them cannot leave the listener behind.
  const cleanup = removeListenerFor({ listener, target, type });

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
  listener: EventListener | null;
  target: EventTarget | null;
  type: string;
}

// Module-scope factory, so the wrapper's context holds the handler alone. It
// calls the handler the way the DOM would have: a function with the current
// target as `this`, an object through `handleEvent`, read at dispatch time.
// Running in a neutral context prevents synchronous DOM events dispatched
// inside an effect or memo (such as `focus()` or `dispatchEvent()`) from
// leaking tracking or owner cleanup registration into the handler.
function listenerFor(
  handler: EventListenerOrEventListenerObject,
): EventListener {
  return function (this: EventTarget, event: Event): void {
    runInNeutralContext(() => {
      if (typeof handler === 'function') {
        handler.call(this, event);
      } else {
        handler.handleEvent(event);
      }
    });
  };
}

// Module-scope factory so the returned cleanup's scope chain holds only the
// state shell, which it clears as it removes the listener.
function removeListenerFor(state: ListenerState): Cleanup {
  return () => {
    const { listener, target, type } = state;

    state.listener = null;
    state.target = null;

    // The listener belongs to this call alone, so removing it in both phases
    // removes exactly its one registration, whichever phase that was.
    if (target && listener) {
      target.removeEventListener(type, listener, true);
      target.removeEventListener(type, listener);
    }
  };
}
