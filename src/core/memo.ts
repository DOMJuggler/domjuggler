import { createMemo } from '../internal/graph.js';
import type { Accessor } from './types.js';

// Wraps a computation in an Accessor so it can be used wherever a reactive
// getter is expected. Memos are lazy, cached, and only recompute when an
// upstream source changes.
export function memo<T>(fn: () => T): Accessor<T> {
  return createMemo(fn);
}
