import { addCleanupToCurrentOwner } from '../internal/owner.js';
import type { Cleanup } from './types.js';

/**
 * Registers a cleanup with the active owner context — an `effect()` run, a
 * `root()`, an `enhance()`/`mount()` scope, or a region branch/row — to run
 * when that context is disposed or re-runs. Called outside any owner context,
 * the cleanup is silently dropped.
 *
 * Cleanups themselves run without tracking or an owner, so their signal reads
 * subscribe nothing and nested `onCleanup()` calls are dropped by that same
 * ownerless rule.
 *
 * @param cleanup - The teardown to register with the current owner.
 */
export function onCleanup(cleanup: Cleanup): void {
  addCleanupToCurrentOwner(cleanup);
}
