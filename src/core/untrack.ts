import { runUntracked } from '../internal/graph.js';

/**
 * Executes `fn` without tracking any signal reads, so the surrounding
 * effect/memo will not re-run when those signals change.
 *
 * @param fn - The function to run untracked.
 * @returns Whatever `fn` returns.
 *
 * @example
 * ```ts
 * effect(() => {
 *   const id = userId(); // tracked — the effect reruns when userId changes
 *   const verbose = untrack(debugFlag); // read without subscribing
 *   render(id, verbose);
 * });
 * ```
 */
export function untrack<T>(fn: () => T): T {
  return runUntracked(fn);
}
