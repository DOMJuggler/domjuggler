import { createMemo } from '../internal/graph.js';
import type { Accessor } from './types.js';

/**
 * Wraps a computation in an `Accessor` so it can be used wherever a reactive
 * getter is expected. Memos are lazy, cached, and only recompute when an
 * upstream source changes.
 *
 * After its owner is disposed, a memo answers from its cache so enclosing
 * cleanups can still read derived values during teardown. Reading a disposed
 * memo that never computed throws because it has no cached value to return.
 *
 * @param fn - The computation to memoise; its signal/memo reads are tracked.
 * @returns An accessor for the cached result; reading it recomputes only when
 * an upstream source has changed, or returns the last cached result after
 * disposal.
 *
 * @example
 * ```ts
 * const [items, setItems] = signal(['a', 'b']);
 * const count = memo(() => items().length);
 *
 * count(); // 2 — computed on first read, cached until items changes
 * ```
 */
export function memo<T>(fn: () => T): Accessor<T> {
  return createMemo(fn);
}
