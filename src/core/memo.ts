import { createMemo } from '../internal/graph.js';
import type { Accessor } from './types.js';

/**
 * Wraps a computation in an `Accessor`: lazy, cached, and recomputed only when
 * an upstream source changes.
 *
 * After its owner is disposed a memo answers from its cache, so enclosing
 * cleanups can still read derived values during teardown. One disposed before
 * it ever computed has no cached value and throws on read.
 *
 * @param fn - The computation to memoise; its signal/memo reads are tracked.
 * Keep it pure: write signals or dispose scopes in `effect()` instead.
 * @returns An accessor for the cached result.
 */
export function memo<T>(fn: () => T): Accessor<T> {
  return createMemo(fn);
}
