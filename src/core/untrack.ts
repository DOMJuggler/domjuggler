import { runUntracked } from '../internal/graph.js';

/**
 * Executes `fn` without tracking any signal reads, so the surrounding
 * effect/memo will not re-run when those signals change.
 *
 * @param fn - The function to run untracked.
 * @returns Whatever `fn` returns.
 */
export function untrack<T>(fn: () => T): T {
  return runUntracked(fn);
}
