import type { Accessor, Cleanup, MaybeAccessor } from '../core/types.js';
import { untrack } from '../core/untrack.js';
import { createEffect } from '../internal/graph.js';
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

  // A binding survives an error after its first run: when the accessor or the
  // write throws, the error still surfaces, the element keeps its last value,
  // and the binding runs again on the next change. Its write is the only side
  // effect, which is why bindings get this and effect() bodies do not.
  return createEffect(() => {
    const resolved = accessor();

    untrack(() => {
      write(resolved);
    });
  }, true);
}
