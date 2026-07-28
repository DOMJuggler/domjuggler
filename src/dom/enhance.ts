import { root as createRoot } from '../core/root.js';
import type { Cleanup } from '../core/types.js';
import { runAll } from '../internal/error-sink.js';
import { addCleanupToCurrentOwner } from '../internal/owner.js';
import { assertSynchronousResult, noop } from '../internal/utils.js';

/**
 * A setup function that receives a DOM root node and optionally returns a
 * cleanup callback to tear down any bindings it created.
 */
export type DomSetup<T extends ParentNode> = (root: T) => Cleanup | undefined;

/** A setup function that relies entirely on owner-registered cleanups. */
export type VoidDomSetup<T extends ParentNode> = (root: T) => void;

type SynchronousDomSetup<T extends ParentNode, Result> = ((root: T) => Result) &
  ([Result] extends [never]
    ? unknown
    : Result extends PromiseLike<unknown>
      ? never
      : unknown);

/**
 * Binds a setup function to an existing DOM subtree inside a reactive root,
 * preserving the markup that is already there. The setup runs immediately and
 * receives the DOM node; register teardown with `onCleanup()` (bindings like
 * `text`/`attr`/`on` do this automatically). Calling the returned cleanup
 * disposes the reactive root, releasing all effects and cleanups registered
 * inside it. A cleanup returned directly by setup belongs to the same root, so
 * it also runs if an enclosing owner disposes a nested `enhance()` or
 * `mount()` scope; every disposal path invokes it at most once. Setup is
 * synchronous: Promise-returning callbacks are rejected because owner context
 * cannot cross an `await`.
 *
 * @param root - The existing element (or other parent node) to enhance.
 * @param setup - Runs once with `root`.
 * @returns A cleanup that disposes the whole enhancement scope.
 *
 * @example
 * ```ts
 * // <section data-counter><button>+1 (<span>0</span>)</button></section>
 * enhance(document.querySelector('[data-counter]')!, (scope) => {
 *   const [count, setCount] = signal(0);
 *   text(scope.querySelector('span')!, count);
 *   on(scope.querySelector('button')!, 'click', () => setCount((c) => c + 1));
 * });
 * ```
 */
export function enhance<T extends ParentNode, Result>(
  root: T,
  setup: SynchronousDomSetup<T, Result>,
): Cleanup {
  return createRoot((dispose) => {
    const maybeCleanup = setup(root);
    assertSynchronousResult(maybeCleanup, 'enhance()/mount() setup');
    const cleanup: Cleanup =
      typeof maybeCleanup === 'function' ? (maybeCleanup as Cleanup) : noop;
    let cleaned = false;
    let disposed = false;

    // The setup cleanup belongs to this scope just like onCleanup()
    // registrations do. Register an exactly-once wrapper so disposal through
    // an enclosing owner cannot bypass it, while the explicit handle can still
    // preserve the public setup-cleanup-before-root-disposal order.
    const cleanupOnce = (): void => {
      if (cleaned) {
        return;
      }

      cleaned = true;
      cleanup();
    };

    if (typeof maybeCleanup === 'function') {
      addCleanupToCurrentOwner(cleanupOnce);
    }

    // Return a combined teardown: user cleanup first, then root disposal.
    // Root disposal still runs if user cleanup fails, so owned effects and
    // cleanups are not leaked through teardown errors. Idempotent: a second
    // call is a no-op so cleanup/dispose never run twice.
    return () => {
      if (disposed) {
        return;
      }

      disposed = true;
      runAll([cleanupOnce, dispose]);
    };
  });
}
