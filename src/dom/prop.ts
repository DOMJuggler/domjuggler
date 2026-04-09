import type { MaybeAccessor } from '../core/types.js';
import { resolveValue } from '../internal/utils.js';

// Sets a JavaScript property (not an HTML attribute) on a DOM node.
// Use this for IDL properties like `value`, `checked`, `indeterminate`, etc.
// that do not have a 1:1 mapping with HTML attributes.
export function prop<
  T extends Record<string, unknown>,
  K extends keyof T & string,
>(node: T, name: K, value: MaybeAccessor<T[K]>): void {
  node[name] = resolveValue(value);
}
