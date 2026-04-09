import { runCleanups, withCleanupContext } from './cleanup.js';
import type { Cleanup } from './types.js';

// Creates a reactive ownership root. The provided function receives a
// `dispose` callback; calling it tears down every cleanup registered inside
// this root (via onCleanup or effect return values).
// This is the top-level boundary that prevents cleanup leaks — every
// long-lived reactive tree should be wrapped in a root.
export function root<T>(fn: (dispose: Cleanup) => T): T {
  // Forward-declared so the inner fn can reference it before it's assigned.
  let dispose: Cleanup = () => {};

  // Run fn inside a cleanup context; any onCleanup() calls are collected.
  const { cleanups, value } = withCleanupContext(() => fn(() => dispose()));

  // Wire up dispose to run all collected cleanups.
  dispose = () => {
    runCleanups(cleanups);
  };

  return value;
}
