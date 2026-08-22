import { root as createRoot } from '../core/root.js';
import type { Cleanup } from '../core/types.js';
import { runAll } from '../internal/error-sink.js';
import { addCleanupToCurrentOwner, runCleanup } from '../internal/owner.js';
import { assertSynchronousResult } from '../internal/utils.js';

/**
 * A setup function that receives a DOM root node and optionally returns a
 * cleanup callback to tear down any bindings it created.
 */
export type DomSetup<T extends ParentNode> = (root: T) => Cleanup | undefined;

/** A setup function that relies entirely on owner-registered cleanups. */
export type VoidDomSetup<T extends ParentNode> = (root: T) => void;

/**
 * Internal generic constraint shared by `enhance()` and `mount()`. It is
 * exported from this module for reuse, but intentionally omitted from `dom`.
 */
export type SynchronousDomSetup<T extends ParentNode, Result> = ((
  root: T,
) => Result) &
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
 * Only a returned function is treated as cleanup; other synchronous return
 * values are ignored.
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

    // Keep the teardown references behind one mutable state object so both
    // closures can be built by module-scope factories. Creating them inline
    // would place them in a context that still reaches `root` and `setup`, so
    // a retained handle would pin the enhanced element and its setup function
    // long after disposal.
    const state: EnhanceState = {
      cleaned: false,
      cleanup:
        typeof maybeCleanup === 'function'
          ? (maybeCleanup as Cleanup)
          : undefined,
      dispose,
      disposed: false,
    };

    // The setup cleanup belongs to this scope just like onCleanup()
    // registrations do. Register an exactly-once wrapper so disposal through
    // an enclosing owner cannot bypass it, while the explicit handle can still
    // preserve the public setup-cleanup-before-root-disposal order.
    const cleanupOnce = cleanupOnceFor(state);

    if (state.cleanup) {
      addCleanupToCurrentOwner(cleanupOnce);
    }

    return handleFor(state, cleanupOnce);
  });
}

interface EnhanceState {
  cleaned: boolean;
  cleanup: Cleanup | undefined;
  dispose: Cleanup | undefined;
  disposed: boolean;
}

// Runs the setup cleanup at most once and drops the reference as it goes, so
// neither the owner registration nor a retained handle keeps it afterwards.
function cleanupOnceFor(state: EnhanceState): Cleanup {
  return () => {
    if (state.cleaned) {
      return;
    }

    state.cleaned = true;
    const cleanup = state.cleanup;
    state.cleanup = undefined;
    if (cleanup) {
      runCleanup(cleanup);
    }
  };
}

// Combined teardown: user cleanup first, then root disposal. Root disposal
// still runs if user cleanup fails, so owned effects and cleanups are not
// leaked through teardown errors. Idempotent: a second call is a no-op so
// cleanup/dispose never run twice. Afterwards the state holds no application
// or DOM data; disposal through an enclosing owner clears the setup cleanup
// but leaves the disposer (and its already-emptied owner) until the explicit
// handle runs.
function handleFor(state: EnhanceState, cleanupOnce: Cleanup): Cleanup {
  return () => {
    if (state.disposed) {
      return;
    }

    state.disposed = true;
    const dispose = state.dispose;
    state.dispose = undefined;
    runAll([cleanupOnce, dispose]);
  };
}
