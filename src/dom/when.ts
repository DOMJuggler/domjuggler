import { onCleanup } from '../core/cleanup.js';
import { effect } from '../core/effect.js';
import type { Cleanup, MaybeAccessor } from '../core/types.js';
import { untrack } from '../core/untrack.js';
import { createErrorSink } from '../internal/error-sink.js';
import { resolveValue } from '../internal/utils.js';
import {
  captureRegionOwner,
  createAnchors,
  type DomContentResult,
  type RegionOptions,
  type RegionScope,
  renderScope,
} from './region.js';

/**
 * Anchored conditional region. Evaluates `condition` (static or reactive) and
 * renders `render` while it is truthy, or `fallback` (if provided) while it
 * is falsy, swapping the DOM between paired comment anchors as the boolean
 * flips.
 *
 * Branch builders run untracked and may return a Node, a DocumentFragment, a
 * readonly array of nodes, or nothing. They must be synchronous: a
 * Promise-returning builder is rejected with a `TypeError`. Reactive data read
 * while building a node is *not* tracked — connect it through a DOM binding or
 * an explicit `effect()`. Each active branch gets its own owner scope, so a swap disposes
 * the outgoing branch's effects, cleanups, and DOM before the incoming branch
 * renders.
 *
 * Render failures are terminal. An initial render that throws removes its scope
 * and the anchors before rethrowing. A later one disposes the failed incoming
 * scope and stops the controlling effect; the outgoing branch is already gone,
 * so the region stays empty — dispose and recreate it before retrying. Any
 * other error escaping a later update — a throwing condition, a throwing
 * outgoing cleanup — stops the region the same way: it surfaces once, and later
 * writes are ignored without another error.
 *
 * Calling the returned cleanup from a condition, render, fallback, or outgoing
 * cleanup, or from a custom element callback that inserting the incoming branch
 * runs, stops the current swap without a structural DOM error, rolling back any
 * in-progress incoming scope.
 *
 * @param parent - The node the region's comment anchors are inserted into. It
 * must be a stable container: an ordinary `DocumentFragment` empties when it is
 * inserted, so it is rejected with an error rather than leaving the region
 * pointing at an empty parent. Fragments returned *from* `render`/`fallback`
 * are unaffected.
 * @param condition - A static value or accessor; coerced to boolean.
 * @param render - Builds the truthy branch's content.
 * @param fallback - Optional; builds the falsy branch's content.
 * @param options - `before` inserts the region before an existing child.
 * @returns An idempotent, owner-linked cleanup that tears down the whole
 * region; after explicit or owner-driven teardown, later calls are no-ops.
 */
export function when(
  parent: Node,
  condition: MaybeAccessor<unknown>,
  render: () => DomContentResult,
  fallback?: () => DomContentResult,
  options?: RegionOptions,
): Cleanup {
  const regionOwner = captureRegionOwner();
  const { end, removeAnchors } = createAnchors(parent, 'when', options?.before);

  // Keep every potentially large reference behind one mutable state object.
  // The same teardown is both owner-linked and returned to standalone callers;
  // once either path runs, a retained handle keeps only this cleared shell.
  const state: {
    condition: MaybeAccessor<unknown> | undefined;
    current: RegionScope | null;
    disposed: boolean;
    end: Node | null;
    fallback: (() => DomContentResult) | undefined;
    parent: Node | null;
    regionOwner: ReturnType<typeof captureRegionOwner>;
    removeAnchors: Cleanup | undefined;
    render: (() => DomContentResult) | undefined;
    rendered: boolean;
    shown: boolean;
    stop: Cleanup | undefined;
  } = {
    condition,
    current: null,
    disposed: false,
    end,
    fallback,
    parent,
    regionOwner,
    removeAnchors,
    render,
    rendered: false,
    shown: false,
    stop: undefined,
  };

  // Null `current` before disposing so a throwing branch cleanup cannot leave a
  // disposed scope referenced (which would risk a later double-dispose).
  const clear = (): void => {
    const scope = state.current;
    state.current = null;
    scope?.dispose();
  };

  const disposeRegion = (): void => {
    if (state.disposed) {
      return;
    }

    state.disposed = true;

    const stop = state.stop;
    const anchors = state.removeAnchors;
    state.stop = undefined;
    state.removeAnchors = undefined;

    const sink = createErrorSink();

    if (stop) {
      sink.run(stop);
    }

    sink.run(clear);

    if (anchors) {
      sink.run(anchors);
    }

    // Sever render/data/DOM references even when a cleanup above throws.
    state.condition = undefined;
    state.end = null;
    state.fallback = undefined;
    state.parent = null;
    state.regionOwner = null;
    state.render = undefined;
    sink.rethrow();
  };

  // Owner disposal and the returned cleanup now use the exact same teardown.
  // This also clears the state captured by a handle retained after its owner.
  onCleanup(disposeRegion);

  try {
    state.stop = effect(() => {
      if (state.disposed) {
        return;
      }

      // An owner disposes its newest children first and runs its cleanups —
      // this region's teardown among them — last. A cleanup of anything
      // created after this effect, the region's own branches included, can
      // therefore write a signal that reruns it while the owner is being torn
      // down. Rendering would throw, since the owner rejects new work, and
      // returning would leave the current branch's bindings live to run
      // against the state that write removed. Run this region's teardown now
      // instead: it is idempotent, so the owner's later call is a no-op.
      if (state.regionOwner?.disposed) {
        disposeRegion();
        return;
      }

      const visible = Boolean(resolveValue(state.condition));

      if (state.disposed) {
        return;
      }

      untrack(() => {
        // Re-render only when the branch actually flips. This keeps the active
        // branch's DOM and inner state stable when an upstream signal changes but
        // the boolean result does not.
        if (state.rendered && visible === state.shown) {
          return;
        }

        // Dispose the outgoing branch best-effort, then always render the
        // incoming one. A throwing outgoing cleanup surfaces after the swap
        // completes rather than aborting it.
        const sink = createErrorSink();
        sink.run(clear);

        if (state.disposed) {
          sink.rethrow();
          return;
        }

        state.shown = visible;
        state.rendered = true;

        const branch = visible ? state.render : state.fallback;
        const parentNode = state.parent;
        const endNode = state.end;
        state.current =
          branch && parentNode && endNode
            ? renderScope(
                state.regionOwner,
                parentNode,
                endNode,
                branch,
                () => !state.disposed,
              )
            : null;

        sink.rethrow();
      });
    });
  } catch (error) {
    // No cleanup handle is returned after an initial failure, so remove any
    // branch scope and anchors before propagating the original error.
    try {
      disposeRegion();
    } catch {
      // Preserve the initial render error over rollback failures.
    }
    throw error;
  }

  return disposeRegion;
}
