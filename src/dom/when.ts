import { onCleanup } from '../core/cleanup.js';
import { effect } from '../core/effect.js';
import type { Cleanup, MaybeAccessor } from '../core/types.js';
import { untrack } from '../core/untrack.js';
import { createErrorSink } from '../internal/error-sink.js';
import { resolveValue } from '../internal/utils.js';
import {
  captureRegionOwner,
  createAnchors,
  type DomContent,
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
 * `render`/`fallback` may return a Node, a DocumentFragment, a readonly array
 * of nodes, or nothing. Branch builders run untracked. Reactive data read
 * directly while building a node is not tracked; connect it through a DOM
 * binding or explicit `effect()`. The active branch runs inside its own owner
 * scope, so swapping disposes the outgoing branch's effects, cleanups, and
 * DOM before the incoming branch renders. If the initial render throws, its
 * scope and the region anchors are removed before the error is rethrown. If a
 * later branch render throws, structural reconciliation is terminal: the
 * failed incoming scope is disposed and the controlling effect stops. The
 * outgoing branch was already disposed, so the region remains empty; dispose
 * and recreate it before retrying.
 *
 * Calling the returned cleanup from a later condition, render, fallback, or
 * outgoing-branch cleanup stops the current swap without a structural DOM
 * error; any in-progress incoming scope is rolled back.
 *
 * @param parent - The node the region's comment anchors are inserted into.
 * @param condition - A static value or accessor; coerced to boolean.
 * @param render - Builds the truthy branch's content.
 * @param fallback - Optional; builds the falsy branch's content.
 * @param options - `before` inserts the region before an existing child.
 * @returns An idempotent, owner-linked cleanup that tears down the whole
 * region; after explicit or owner-driven teardown, later calls are no-ops.
 *
 * @example
 * ```ts
 * when(scope, open, () => {
 *   const note = document.createElement('p');
 *   text(note, message);
 *   return note;
 * });
 * ```
 */
export function when(
  parent: Node,
  condition: MaybeAccessor<unknown>,
  render: () => DomContent,
  fallback?: () => DomContent,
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
    fallback: (() => DomContent) | undefined;
    parent: Node | null;
    regionOwner: ReturnType<typeof captureRegionOwner>;
    removeAnchors: Cleanup | undefined;
    render: (() => DomContent) | undefined;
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
