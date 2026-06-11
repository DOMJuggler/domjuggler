import { runBatch } from '../internal/graph.js';

/**
 * Groups multiple signal writes so that dependent effects only run once,
 * after all writes complete.
 *
 * @param fn - The function performing the writes.
 * @returns Whatever `fn` returns.
 *
 * @example
 * ```ts
 * batch(() => {
 *   setFirst('Ada');
 *   setLast('Lovelace');
 * }); // effects depending on both signals flush once, after the batch
 * ```
 */
export function batch<T>(fn: () => T): T {
  return runBatch(fn);
}
