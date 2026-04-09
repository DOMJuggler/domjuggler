import type { MaybeAccessor } from '../core/types.js';
import { resolveValue } from '../internal/utils.js';

// Accepted shapes for class values:
//   - "foo bar"               — a plain space-separated class string
//   - ["foo", "bar"]          — an array of class names
//   - { foo: true, bar: false } — an object where truthy values include the key
export type ClassListValue =
  | string
  | string[]
  | Record<string, boolean | null | undefined>;

// Sets the className of an element based on a flexible class-list value.
// Replaces the entire className each time, making it safe to call repeatedly
// with a reactive accessor.
export function classList(
  node: Element,
  value: MaybeAccessor<ClassListValue>,
): void {
  const resolved = resolveValue(value);

  // Plain string — assign directly.
  if (typeof resolved === 'string') {
    node.className = resolved;
    return;
  }

  // Array of class names — join with spaces.
  if (Array.isArray(resolved)) {
    node.className = resolved.join(' ');
    return;
  }

  // Object map — keep only keys whose values are truthy.
  node.className = Object.entries(resolved)
    .filter(([, enabled]) => Boolean(enabled))
    .map(([className]) => className)
    .join(' ');
}
