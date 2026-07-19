import type { Cleanup, MaybeAccessor } from '../core/types.js';
import { bindValue } from './bind.js';

/**
 * Sets the text content of a DOM node. Null/undefined values are normalised
 * to an empty string; everything else is coerced via `String()`. Replaces all
 * child nodes of the target with a single text node (an empty string leaves
 * no child node at all). Accepts both static
 * values (one-shot write) and reactive accessors (kept in sync).
 *
 * @param node - The node whose `textContent` is written.
 * @param value - A static value, or an accessor that keeps the text in sync.
 * @returns A cleanup that stops the binding.
 *
 * @example
 * ```ts
 * const [count, setCount] = signal(0);
 * text(label, count); // label re-renders on every setCount
 * ```
 */
export function text(node: Node, value: MaybeAccessor<unknown>): Cleanup {
  return bindValue(value, (resolved) => {
    node.textContent = resolved == null ? '' : String(resolved);
  });
}
