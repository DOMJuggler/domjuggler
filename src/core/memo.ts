import type { Accessor } from './types.js';

// Wraps a computation in an Accessor so it can be used wherever a reactive
// getter is expected. Currently a thin passthrough — every read re-evaluates
// `fn`. Once the reactive graph is wired up, this will cache the result and
// only recompute when upstream signals change.
export function memo<T>(fn: () => T): Accessor<T> {
  return () => fn();
}
