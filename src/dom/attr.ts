import type { Cleanup, MaybeAccessor } from '../core/types.js';
import { bindValue } from './bind.js';

/**
 * Sets or removes an HTML attribute on a DOM element.
 * - If the resolved value is `false`, `null`, or `undefined` the attribute is
 *   removed (useful for boolean attributes like `disabled`).
 * - Otherwise the value is coerced to a string and set on the element.
 * Accepts both static values (one-shot write) and reactive accessors (kept in
 * sync).
 *
 * ARIA states (`aria-expanded`, `aria-hidden`, …) are different: `false`
 * removes the attribute instead of writing `"false"`, so bind the string
 * `'true'`/`'false'` explicitly when the attribute must stay present.
 *
 * @param node - The element to write the attribute on.
 * @param name - The attribute name, passed through to `setAttribute`.
 * @param value - A static value or an accessor; `false`/`null`/`undefined`
 * remove the attribute.
 * @returns A cleanup that stops the binding.
 *
 * @example
 * ```ts
 * attr(button, 'aria-expanded', () => (open() ? 'true' : 'false'));
 * ```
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
