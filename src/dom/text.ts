import type { Cleanup, MaybeAccessor } from '../core/types.js';
import { bindValue } from './bind.js';

/**
 * Sets the text content of a DOM node, replacing all its children with a single
 * text node (an empty string leaves no child at all). `null`/`undefined` become
 * an empty string; everything else is coerced with `String()`. Takes a static
 * value (one-shot write) or an accessor (kept in sync).
 *
 * @param node - The node whose `textContent` is written.
 * @param value - A static value, or an accessor that keeps the text in sync.
 * @returns A cleanup that stops the binding.
 */
export function text(node: Node, value: MaybeAccessor<unknown>): Cleanup {
  return bindValue(value, (resolved) => {
    node.textContent = resolved == null ? '' : String(resolved);
  });
}
