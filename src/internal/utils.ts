import type { MaybeAccessor } from '../core/types.js';

// A do-nothing function used as a default cleanup/callback placeholder.
export const noop = (): void => {};

// Detects a PromiseLike result without relying on realm-specific constructors,
// and observes any eventual rejection before the synchronous lifecycle contract
// reports its own error. Returns true when the value was PromiseLike.
export function observePromiseLikeResult(value: unknown): boolean {
  if (
    value === null ||
    (typeof value !== 'object' && typeof value !== 'function') ||
    typeof (value as { then?: unknown }).then !== 'function'
  ) {
    return false;
  }

  void Promise.resolve(value as PromiseLike<unknown>).catch(noop);
  return true;
}

// Ownership and dependency tracking only stay active until a callback returns.
// Consume an accidentally returned thenable's rejection, then fail
// synchronously so JavaScript and callbacks hidden behind a void-return type do
// not silently lose cleanup/tracking.
export function assertSynchronousResult(value: unknown, apiName: string): void {
  if (!observePromiseLikeResult(value)) {
    return;
  }

  throw new TypeError(
    `${apiName} callback must be synchronous and must not return a PromiseLike value.`,
  );
}

// Unwraps a MaybeAccessor: if the value is a function (i.e. a reactive
// accessor) it is called to get the current value; otherwise the static
// value is returned as-is. This lets DOM helpers accept both reactive and
// plain values through a single parameter.
export function resolveValue<T>(value: MaybeAccessor<T>): T {
  if (typeof value === 'function') {
    return (value as () => T)();
  }

  return value;
}
