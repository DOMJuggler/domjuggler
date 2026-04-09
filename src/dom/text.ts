import type { MaybeAccessor } from '../core/types.js';
import { resolveValue } from '../internal/utils.js';

// Sets the text content of a DOM node. Null/undefined values are normalised
// to an empty string; everything else is coerced via String().
// Replaces all child nodes of the target with a single text node.
export function text(node: Node, value: MaybeAccessor<unknown>): void {
  const resolved = resolveValue(value);
  node.textContent = resolved == null ? '' : String(resolved);
}
