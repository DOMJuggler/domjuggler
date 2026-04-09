import { runCleanups, withCleanupContext } from './cleanup.js';
import type { Cleanup, MaybeCleanup } from './types.js';

// Runs a side-effect function inside a cleanup context. Any onCleanup()
// calls made during `fn` are captured, and if `fn` itself returns a cleanup
// function it is added to the list as well.
// Returns a dispose function that, when called, runs all collected cleanups
// in reverse order, tearing down the effect and any resources it acquired.
export function effect(fn: () => MaybeCleanup): Cleanup {
  // Execute fn inside a cleanup context so onCleanup() calls are captured.
  const { cleanups, value } = withCleanupContext(fn);

  // If fn returned a cleanup function, add it to the list.
  if (typeof value === 'function') {
    cleanups.push(value);
  }

  // Return a dispose function that runs every captured cleanup.
  return () => {
    runCleanups(cleanups);
  };
}
