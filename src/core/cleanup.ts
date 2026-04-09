import type { Cleanup } from './types.js';

// Stack of cleanup arrays. Each withCleanupContext() pushes a new array;
// onCleanup() appends to the topmost one. This lets nested contexts
// (effects inside roots, etc.) each collect their own cleanups.
const cleanupStack: Cleanup[][] = [];

// Registers a cleanup function with the currently active context.
// If called outside any context the cleanup is silently dropped.
export function onCleanup(cleanup: Cleanup): void {
  const current = cleanupStack[cleanupStack.length - 1];

  if (current) {
    current.push(cleanup);
  }
}

// Executes `fn` inside a fresh cleanup context. Returns the collected
// cleanup functions together with the value produced by `fn`.
// The context is always popped (via finally) even if `fn` throws.
export function withCleanupContext<T>(fn: () => T): {
  cleanups: Cleanup[];
  value: T;
} {
  const cleanups: Cleanup[] = [];
  cleanupStack.push(cleanups);

  try {
    return {
      cleanups,
      value: fn(),
    };
  } finally {
    cleanupStack.pop();
  }
}

// Runs every cleanup in the array in reverse order (LIFO) and empties the
// array, ensuring resources are released from innermost to outermost.
export function runCleanups(cleanups: Cleanup[]): void {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
}
