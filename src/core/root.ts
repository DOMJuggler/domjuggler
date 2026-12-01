import { runWithExecutionContext } from '../internal/execution-context.js';
import { createOwner, disposeOwner } from '../internal/owner.js';
import { assertSynchronousResult } from '../internal/utils.js';
import type { Cleanup } from './types.js';

type SynchronousRoot<Result> = ((dispose: Cleanup) => Result) &
  (0 extends 1 & Result
    ? unknown
    : [Extract<Result, PromiseLike<unknown>>] extends [never]
      ? unknown
      : never);

// Module-scope factory so the returned closure's scope chain holds only
// `owner`, never the caller's `fn`. Built inline, the two would share one
// retained context on V8, and a retained dispose handle would pin the whole
// setup callback and everything it closed over.
function disposerFor(owner: ReturnType<typeof createOwner>): Cleanup {
  return () => {
    disposeOwner(owner);
  };
}

/**
 * Creates a reactive ownership root — the top-level boundary that prevents
 * cleanup leaks, so every long-lived reactive tree should be wrapped in one.
 * `fn` receives a `dispose` callback that tears down everything registered
 * inside the root, via `onCleanup` or effect return values.
 *
 * `fn` must be synchronous, because owner context is restored as soon as it
 * returns, and it runs untracked: its own reads never subscribe an enclosing
 * effect or memo. After `dispose`, creating or registering owned work throws
 * rather than silently detaching it from the disposed root.
 *
 * @param fn - Receives the root's `dispose` callback.
 * @returns Whatever `fn` returns.
 */
export function root<Result>(fn: SynchronousRoot<Result>): Result {
  const owner = createOwner();
  const dispose: Cleanup = disposerFor(owner);

  try {
    // Owned but untracked: a read here must not subscribe the effect or memo
    // that created this root, whose rerun would dispose and rebuild it.
    const result = runWithExecutionContext(null, owner, () => fn(dispose));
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
