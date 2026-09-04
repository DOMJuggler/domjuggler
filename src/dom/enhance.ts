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
 * preserving the markup already there. Setup runs immediately with the node;
 * register teardown with `onCleanup()`, which bindings like `text`/`attr`/`on`
 * do for you. The returned cleanup disposes the root and everything registered
 * inside it.
 *
 * Setup must be synchronous, since owner context cannot cross an `await`. Only
 * a returned *function* counts as cleanup; other return values are ignored. A
 * cleanup returned by setup belongs to the same root, so it also runs when an
 * enclosing owner disposes this scope — at most once across every path.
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

    // Teardown references live behind one mutable state object so both closures
    // can come from module-scope factories. Built inline they would sit in a
    // context that still reaches `root` and `setup`, and a retained handle would
    // pin the enhanced element and its setup function after disposal.
    const state: EnhanceState = {
      cleaned: false,
      cleanup:
        typeof maybeCleanup === 'function'
          ? (maybeCleanup as Cleanup)
          : undefined,
      dispose,
      disposed: false,
    };

    // The setup cleanup belongs to this scope like an onCleanup() registration.
    // An exactly-once wrapper stops disposal through an enclosing owner from
    // bypassing it, while leaving the explicit handle free to keep the public
    // setup-cleanup-before-root-disposal order.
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

// Combined teardown: user cleanup first, then root disposal — which still runs
// if the user cleanup throws, so teardown errors cannot leak owned effects.
// Idempotent, so neither step runs twice, and the state holds no application or
// DOM data afterwards. Disposal through an enclosing owner clears the setup
// cleanup but leaves the disposer until the explicit handle runs.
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
