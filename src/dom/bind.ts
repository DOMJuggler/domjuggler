import { effect } from '../core/effect.js';
import type { Accessor, Cleanup, MaybeAccessor } from '../core/types.js';
import { untrack } from '../core/untrack.js';
import { noop } from '../internal/utils.js';

export function bindValue<T>(
  value: MaybeAccessor<T>,
  write: (value: T) => void,
): Cleanup {
  if (typeof value !== 'function') {
    untrack(() => {
      write(value);
    });

    return noop;
  }

  const accessor = value as Accessor<T>;

  return effect(() => {
    const resolved = accessor();

    untrack(() => {
      write(resolved);
    });
  });
}
