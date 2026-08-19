import { createOwner, disposeOwner, runWithOwner } from '../internal/owner.js';
import { assertSynchronousResult } from '../internal/utils.js';
import type { Cleanup } from './types.js';

type SynchronousRoot<Result> = ((dispose: Cleanup) => Result) &
  ([Result] extends [never]
    ? unknown
    : Result extends PromiseLike<unknown>
      ? never
      : unknown);

/**
 * Creates a reactive ownership root. The provided function receives a
 * `dispose` callback; calling it tears down every cleanup registered inside
 * this root (via `onCleanup` or effect return values). This is the top-level
 * boundary that prevents cleanup leaks — every long-lived reactive tree
 * should be wrapped in a root. The setup callback must be synchronous because
 * owner context is restored as soon as it returns. Calling `dispose` closes
 * the boundary immediately; creating or registering owned work afterward
 * throws instead of detaching that work from the disposed root.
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
// Module-scope factory: the returned closure's scope chain contains only
// `owner`, never the caller's `fn`. Built inline, `dispose` and `fn` can share
// one retained lexical context (engines are free to allocate environments
// differently, but V8 does share it here), so a retained dispose handle would
// pin the whole setup callback — and everything it closed over — for as long
// as that handle stays reachable.
function disposerFor(owner: ReturnType<typeof createOwner>): Cleanup {
  return () => {
    disposeOwner(owner);
  };
}

export function root<Result>(fn: SynchronousRoot<Result>): Result {
  const owner = createOwner();
  const dispose: Cleanup = disposerFor(owner);

  try {
    const result = runWithOwner(owner, () => fn(dispose));
    assertSynchronousResult(result, 'root()');
    return result;
  } catch (error) {
    try {
      dispose();
    } catch {
      // Preserve the root setup error.
    }

    throw error;
  }
}
