import { root as createRoot } from '../core/root.js';
import type { Cleanup } from '../core/types.js';
import { noop } from '../internal/utils.js';

/**
 * A setup function that receives a DOM root node and optionally returns a
 * cleanup callback to tear down any bindings it created.
 */
export type DomSetup<T extends ParentNode> = (root: T) => Cleanup | undefined;

/** A setup function that relies entirely on owner-registered cleanups. */
export type VoidDomSetup<T extends ParentNode> = (root: T) => void;

/**
 * Binds a setup function to an existing DOM subtree inside a reactive root,
 * preserving the markup that is already there. The setup runs immediately and
 * receives the DOM node; register teardown with `onCleanup()` (bindings like
 * `text`/`attr`/`on` do this automatically). Calling the returned cleanup
 * disposes the reactive root, releasing all effects and cleanups registered
 * inside it.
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
export function enhance<T extends ParentNode>(
  root: T,
  setup: VoidDomSetup<T>,
): Cleanup;
/**
 * Binds a setup function to an existing DOM subtree inside a reactive root,
 * preserving the markup that is already there. When the returned cleanup is
 * called, it first runs the setup's own cleanup (if any) and then disposes
 * the reactive root, releasing all effects and cleanups registered inside it.
 *
 * @param root - The existing element (or other parent node) to enhance.
 * @param setup - Runs once with `root`; may return its own cleanup.
 * @returns A cleanup that runs the setup's cleanup, then disposes the root.
 */
export function enhance<T extends ParentNode>(
  root: T,
  setup: DomSetup<T>,
): Cleanup;
// Implementation shared by both overloads.
export function enhance<T extends ParentNode>(
  root: T,
  setup: (root: T) => unknown,
): Cleanup {
  return createRoot((dispose) => {
    const maybeCleanup = setup(root);
    const cleanup = typeof maybeCleanup === 'function' ? maybeCleanup : noop;
    let disposed = false;

    // Return a combined teardown: user cleanup first, then root disposal.
    // Root disposal still runs if user cleanup fails, so owned effects and
    // cleanups are not leaked through teardown errors.
    return () => {
      if (disposed) {
        return;
      }

      disposed = true;

      let firstError: unknown;
      let hasError = false;

      try {
        cleanup();
      } catch (error) {
        firstError = error;
        hasError = true;
      }

      try {
        dispose();
      } catch (error) {
        if (!hasError) {
          firstError = error;
          hasError = true;
        }
      }

      if (hasError) {
        throw firstError;
      }
    };
  });
}
