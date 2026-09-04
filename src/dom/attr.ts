import type { Cleanup, MaybeAccessor } from '../core/types.js';
import { bindValue } from './bind.js';

/**
 * Sets or removes an HTML attribute on a DOM element. `false`, `null`, and
 * `undefined` remove it (which is what boolean attributes like `disabled`
 * want); anything else is stringified and written. Takes a static value
 * (one-shot write) or an accessor (kept in sync).
 *
 * ARIA states are the trap: `false` removes `aria-expanded` rather than writing
 * `"false"`, so bind the string `'true'`/`'false'` when the attribute must stay
 * present — `attr(button, 'aria-expanded', () => (open() ? 'true' : 'false'))`.
 *
 * @param node - The element to write the attribute on.
 * @param name - The attribute name, passed through to `setAttribute`.
 * @param value - A static value or an accessor; `false`/`null`/`undefined`
 * remove the attribute.
 * @returns A cleanup that stops the binding.
 */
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
