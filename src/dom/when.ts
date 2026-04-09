import type { MaybeAccessor } from '../core/types.js';
import { resolveValue } from '../internal/utils.js';

// Conditional rendering helper. Evaluates `condition` (which can be a
// static boolean or a reactive accessor) and calls `render` when truthy,
// or `fallback` (if provided) when falsy.
// Returns the result of whichever branch was taken, or undefined if the
// condition is false and no fallback was supplied.
export function when<T>(
  condition: MaybeAccessor<boolean>,
  render: () => T,
  fallback?: () => T,
): T | undefined {
  return resolveValue(condition) ? render() : fallback?.();
}
