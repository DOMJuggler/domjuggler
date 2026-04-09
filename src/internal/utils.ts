import type { MaybeAccessor } from '../core/types.js';

// A do-nothing function used as a default cleanup/callback placeholder.
export const noop = (): void => {};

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
