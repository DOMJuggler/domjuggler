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
 * of nodes, or nothing. The active branch runs inside its own owner scope, so
 * swapping disposes the outgoing branch's effects, cleanups, and DOM before
 * the incoming branch renders. If the initial render throws, its scope and the
 * region anchors are removed before the error is rethrown. If a later branch
 * render throws, the outgoing branch is already gone, the failed incoming
 * scope is disposed, and the controlling effect stops; dispose and recreate
 * the region before retrying.
 *
 * @param parent - The node the region's comment anchors are inserted into.
 * @param condition - A static value or accessor; coerced to boolean.
 * @param render - Builds the truthy branch's content.
 * @param fallback - Optional; builds the falsy branch's content.
 * @param options - `before` inserts the region before an existing child.
 * @returns A cleanup that tears down the whole region.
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

  // Owner-linked anchor removal: disposing the surrounding scope removes the
  // anchors too. The branch scope (a child of the region owner) removes its own
  // nodes. Standalone callers rely on the returned cleanup instead.
  onCleanup(removeAnchors);

  let current: RegionScope | null = null;
  let rendered = false;
  let shown = false;

  // Null `current` before disposing so a throwing branch cleanup cannot leave a
  // disposed scope referenced (which would risk a later double-dispose).
  const clear = (): void => {
    const scope = current;
    current = null;
    scope?.dispose();
  };

  let stop: Cleanup;

  try {
    stop = effect(() => {
      const visible = Boolean(resolveValue(condition));

      untrack(() => {
        // Re-render only when the branch actually flips. This keeps the active
        // branch's DOM and inner state stable when an upstream signal changes but
        // the boolean result does not.
        if (rendered && visible === shown) {
          return;
        }

        // Dispose the outgoing branch best-effort, then always render the
        // incoming one. A throwing outgoing cleanup surfaces after the swap
        // completes rather than aborting it.
        const sink = createErrorSink();
        sink.run(clear);
        shown = visible;
        rendered = true;

        const branch = visible ? render : fallback;
        current = branch ? renderScope(regionOwner, parent, end, branch) : null;
        sink.rethrow();
      });
    });
  } catch (error) {
    // No cleanup handle is returned after an initial failure, so remove any
    // branch scope and anchors before propagating the original error.
    const rollback = createErrorSink();
    rollback.run(clear);
    rollback.run(removeAnchors);
    throw error;
  }

  return () => {
    const sink = createErrorSink();
    sink.run(stop);
    sink.run(clear);
    sink.run(removeAnchors);
    sink.rethrow();
  };
}
