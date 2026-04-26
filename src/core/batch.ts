import { runBatch } from '../internal/graph.js';

// Groups multiple signal writes so that dependent effects only run once,
// after all writes complete.
export function batch<T>(fn: () => T): T {
  return runBatch(fn);
}
