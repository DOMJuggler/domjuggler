import { addCleanupToCurrentOwner } from '../internal/owner.js';
import type { Cleanup } from './types.js';

/**
 * Registers a cleanup function with the currently active owner context — an
 * `effect()` run, a `root()`, an `enhance()`/`mount()` scope, or a region
 * branch/row. The cleanup runs when that context is disposed or re-runs.
 * If called outside any owner context the cleanup is silently dropped.
 * Cleanup callbacks themselves run without dependency tracking or an owner,
 * so signal reads do not subscribe an ambient computation and nested
 * `onCleanup()` calls are dropped by the same ownerless rule.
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
