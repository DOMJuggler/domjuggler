import type { Accessor, Cleanup, MaybeAccessor } from '../core/types.js';
import { runInNeutralContext } from '../internal/execution-context.js';
import { createEffect } from '../internal/graph.js';
import { getOwner } from '../internal/owner.js';
import { noop } from '../internal/utils.js';

export function bindValue<T>(
  value: MaybeAccessor<T>,
  write: (value: T) => void,
): Cleanup {
  // Every write runs untracked and ownerless, like an on() handler. A custom
  // element's setter or attributeChangedCallback runs inside it, and a scope it
  // starts there is the element's own: neither this binding, which disposes
  // its owned work on every rerun, nor an effect around a static write may
  // adopt it.
  if (typeof value !== 'function') {
    runInNeutralContext(() => {
      write(value);
    });

    return noop;
  }

  const accessor = value as Accessor<T>;

  // A binding survives an error after its first run: when the accessor or the
  // write throws, the error still surfaces, nothing more is written (though a
  // setter may have changed the element before it threw), and the binding runs
  // again on the next change. Its write is the only side effect, which is why
  // bindings get this and effect() bodies do not.
  return createEffect(() => {
    const resolved = accessor();

    // The accessor is user code and may have disposed this binding's scope,
    // whose cleanups have then run. Writing now would undo what they restored.
    if (getOwner()?.disposed) {
      return;
    }

    runInNeutralContext(() => {
      write(resolved);
    });
  }, true);
}
