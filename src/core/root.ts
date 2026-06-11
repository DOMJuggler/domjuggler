import { createOwner, disposeOwner, runWithOwner } from '../internal/owner.js';
import type { Cleanup } from './types.js';

/**
 * Creates a reactive ownership root. The provided function receives a
 * `dispose` callback; calling it tears down every cleanup registered inside
 * this root (via `onCleanup` or effect return values). This is the top-level
 * boundary that prevents cleanup leaks — every long-lived reactive tree
 * should be wrapped in a root.
 *
 * @param fn - Receives the root's `dispose` callback.
 * @returns Whatever `fn` returns.
 *
 * @example
 * ```ts
 * const dispose = root((dispose) => {
 *   effect(() => console.log(count()));
 *   return dispose;
 * });
 *
 * dispose(); // tears down everything created inside the root
 * ```
 */
export function root<T>(fn: (dispose: Cleanup) => T): T {
  const owner = createOwner();
  const dispose: Cleanup = () => {
    disposeOwner(owner);
  };

  try {
    return runWithOwner(owner, () => fn(dispose));
  } catch (error) {
    try {
      dispose();
    } catch {
      // Preserve the root setup error.
    }

    throw error;
  }
}
