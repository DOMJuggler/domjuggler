import {
  addCleanupToCurrentOwner,
  runCleanups as runOwnerCleanups,
} from '../internal/owner.js';
import type { Cleanup } from './types.js';

// Registers a cleanup function with the currently active context.
// If called outside any owner context the cleanup is silently dropped.
export function onCleanup(cleanup: Cleanup): void {
  addCleanupToCurrentOwner(cleanup);
}

// Runs every cleanup in the array in reverse order (LIFO) and empties the
// array, ensuring resources are released from innermost to outermost.
export function runCleanups(cleanups: Cleanup[]): void {
  runOwnerCleanups(cleanups);
}
