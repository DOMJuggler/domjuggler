import { root as createRoot } from '../core/root.js';
import type { Cleanup } from '../core/types.js';
import {
  addCleanupToCurrentOwner,
  getOwner,
  runCleanup,
} from '../internal/owner.js';
import { assertSynchronousResult } from '../internal/utils.js';

/**
 * A setup function that receives a DOM root node and optionally returns a
 * cleanup callback to tear down any bindings it created. Returning nothing at
 * all — as a separately declared function with no `return` does — is
 * equivalent to returning `undefined`.
 *
 * This alias is for annotating your own setup callbacks. `enhance()` and
 * `mount()` accept any synchronous callback directly and never require it.
 */
export type DomSetup<T extends ParentNode> = (
  root: T,
  // biome-ignore lint/suspicious/noConfusingVoidType: `void` is load-bearing in this callback return. Narrowing it to `undefined` rejects a separately declared setup function whose body has no `return`.
) => Cleanup | void;

/**
 * Internal generic constraint shared by `enhance()` and `mount()`. It is
 * exported from this module for reuse, but intentionally omitted from `dom`.
 */
export type SynchronousDomSetup<T extends ParentNode, Result> = ((
  root: T,
) => Result) &
  (0 extends 1 & Result
    ? unknown
    : [Extract<Result, PromiseLike<unknown>>] extends [never]
      ? unknown
      : never);

/**
 * Binds a setup function to an existing DOM subtree inside a reactive root,
 * preserving the markup already there. Setup runs immediately and untracked
 * with the node; register teardown with `onCleanup()`, which bindings like
 * `text`/`attr`/`on` do for you. The returned cleanup disposes the root and
 * everything registered inside it.
 *
 * Setup must be synchronous, since owner context cannot cross an `await`. Only
 * a returned *function* counts as cleanup; other return values are ignored.
 *
 * A cleanup returned by setup is registered on this scope like a trailing
 * `onCleanup()` call, so every disposal path — the returned handle or an
 * enclosing owner — tears the scope down in the same order: owned children
 * first, then the setup cleanup, then anything registered during setup. It runs
 * at most once across those paths, and right away if setup already disposed the
 * scope.
 *
 * @param root - The existing element (or other parent node) to enhance.
 * @param setup - Runs once with `root`.
 * @returns A cleanup that disposes the whole enhancement scope.
 */
export function enhance<T extends ParentNode, Result>(
  root: T,
  setup: SynchronousDomSetup<T, Result>,
): Cleanup {
  return createRoot((dispose) => {
    const maybeCleanup = setup(root);
    assertSynchronousResult(maybeCleanup, 'enhance()/mount() setup');

    // Registering the setup cleanup as an ordinary owned cleanup is what makes
    // one teardown path serve both explicit and enclosing-owner disposal: the
    // owner runs it exactly once, in a neutral context, and best-effort, so a
    // throw here cannot strand the rest of the scope. Wrapping the disposer to
    // run it earlier would reintroduce a second, handle-only ordering.
    if (typeof maybeCleanup === 'function') {
      // Setup may have disposed this scope, through an enclosing owner. Then
      // there is no scope to register on, so the cleanup runs now, as an
      // effect's returned cleanup does when its owner closed during the run.
      // Checked after assertSynchronousResult(), whose `.then` read can run
      // user code too.
      if (getOwner()?.disposed) {
        runCleanup(maybeCleanup as Cleanup);
      } else {
        addCleanupToCurrentOwner(maybeCleanup as Cleanup);
      }
    }

    // `dispose` comes from a module-scope factory in root.ts, so a retained
    // handle holds the owner alone — never `root` or `setup`.
    return dispose;
  });
}
