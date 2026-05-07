import type { Cleanup, MaybeAccessor } from '../core/types.js';
import { bindValue } from './bind.js';

// Sets or removes an HTML attribute on a DOM element.
// - If the resolved value is `false`, `null`, or `undefined` the attribute
//   is removed (useful for boolean attributes like `disabled`).
// - Otherwise the value is coerced to a string and set on the element.
// Accepts both static values and reactive accessors via MaybeAccessor.
export function attr(
  node: Element,
  name: string,
  value: MaybeAccessor<unknown>,
): Cleanup {
  return bindValue(value, (resolved) => {
    if (resolved === false || resolved == null) {
      node.removeAttribute(name);
      return;
    }

    node.setAttribute(name, String(resolved));
  });
}
