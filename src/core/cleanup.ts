import {
  addCleanupToCurrentOwner,
  runCleanups as runOwnerCleanups,
} from '../internal/owner.js';
import type { Cleanup } from './types.js';

/**
 * Registers a cleanup function with the currently active owner context — an
 * `effect()` run, a `root()`, an `enhance()`/`mount()` scope, or a region
 * branch/row. The cleanup runs when that context is disposed or re-runs.
 * If called outside any owner context the cleanup is silently dropped.
 *
 * @param cleanup - The teardown to register with the current owner.
 *
 * @example
 * ```ts
 * effect(() => {
 *   const id = setInterval(tick, delay());
 *   onCleanup(() => clearInterval(id));
 * });
 * ```
 */
export function onCleanup(cleanup: Cleanup): void {
  addCleanupToCurrentOwner(cleanup);
}

// Runs every cleanup in the array in reverse order (LIFO) and empties the
// array, ensuring resources are released from innermost to outermost.
export function runCleanups(cleanups: Cleanup[]): void {
  runOwnerCleanups(cleanups);
}
