import { onCleanup } from '../core/cleanup.js';
import { root } from '../core/root.js';
import type { Cleanup } from '../core/types.js';
import { untrack } from '../core/untrack.js';
import { getOwner, type Owner, runWithOwner } from '../internal/owner.js';

/**
 * Content a render callback may produce for an anchored region. A single
 * node, a document fragment (its children are adopted), a readonly array of
 * nodes, or nothing at all.
 */
export type DomContent =
  | Node
  | DocumentFragment
  | readonly Node[]
  | null
  | undefined;

/** Shared options for anchored region operators (`when`/`each`). */
export interface RegionOptions {
  /**
   * Insert the region before this existing child of `parent`. When omitted
   * the region is appended to the end of `parent`.
   */
  before?: Node | null;
}

// A rendered branch or list item: the DOM nodes it produced plus a dispose
// function that tears down its owner scope (running inner cleanups, which
// includes removing the nodes from the DOM).
export interface RegionScope {
  readonly dispose: Cleanup;
  readonly nodes: Node[];
}

const DOCUMENT_FRAGMENT_NODE = 11;

// Normalises render output into a flat array of nodes. Fragment children are
// captured up front because inserting a fragment empties it. Fragments are
// flattened whether returned directly or nested inside an array, so the scope
// tracks the adopted children rather than the now-empty fragment.
export function toNodeArray(content: DomContent): Node[] {
  if (content == null) {
    return [];
  }

  if (Array.isArray(content)) {
    return content.flatMap((item) => toNodeArray(item));
  }

  const node = content as Node;

  if (node.nodeType === DOCUMENT_FRAGMENT_NODE) {
    return Array.from(node.childNodes);
  }

  return [node];
}

// A pair of comment nodes that bracket a region's content inside `parent`.
export interface RegionAnchors {
  readonly end: Comment;
  readonly removeAnchors: Cleanup;
  readonly start: Comment;
}

// Inserts paired comment anchors into `parent`. Region content lives between
// them, so the operator owns a precise slice of the DOM without disturbing the
// surrounding server-rendered markup.
export function createAnchors(
  parent: Node,
  label: string,
  before?: Node | null,
): RegionAnchors {
  const start = document.createComment(label);
  const end = document.createComment(`/${label}`);
  const reference = before ?? null;

  parent.insertBefore(start, reference);
  parent.insertBefore(end, reference);

  return {
    end,
    removeAnchors: () => {
      start.remove();
      end.remove();
    },
    start,
  };
}

// Moves an already-rendered scope's nodes so they sit immediately before
// `reference`, preserving their relative order. Used by keyed reconciliation.
export function moveBefore(
  parent: Node,
  scope: RegionScope,
  reference: Node | null,
): void {
  for (const node of scope.nodes) {
    parent.insertBefore(node, reference);
  }
}

// Renders content inside a fresh child owner of the region owner, inserts the
// produced nodes before `reference`, and registers node removal as an owner
// cleanup so disposing the scope (directly or via the region owner) detaches
// the DOM. Callers must already be in an untracked context; the render itself
// is untracked defensively so it never subscribes the controlling effect.
export function renderScope(
  regionOwner: Owner | null,
  parent: Node,
  reference: Node | null,
  render: () => DomContent,
): RegionScope {
  return runWithOwner(regionOwner, () =>
    root((dispose) => {
      const nodes = toNodeArray(untrack(render));

      // Register removal before inserting so a mid-insertion failure still
      // detaches the already-inserted nodes when root() disposes the owner.
      // remove() is a no-op for nodes that were never inserted.
      onCleanup(() => {
        for (const node of nodes) {
          (node as ChildNode).remove();
        }
      });

      for (const node of nodes) {
        parent.insertBefore(node, reference);
      }

      return { dispose, nodes };
    }),
  );
}

// Captures the owner active at region-creation time. Branch/item scopes are
// parented here (not to the controlling effect) so they survive effect reruns
// and are torn down when the surrounding scope disposes.
export function captureRegionOwner(): Owner | null {
  return getOwner();
}

// Collects the first error while letting every step run. Region teardown and
// reconciliation use this so a single throwing cleanup cannot leave other
// scopes alive or anchors attached — matching the best-effort owner cleanup
// model in src/internal/owner.ts.
export interface ErrorSink {
  // Runs `step`, capturing the first error instead of letting it propagate.
  run: (step: () => void) => void;
  // Rethrows the first captured error, if any, and resets the sink.
  rethrow: () => void;
}

export function createErrorSink(): ErrorSink {
  let caught = false;
  let value: unknown;

  return {
    rethrow: () => {
      if (!caught) {
        return;
      }

      caught = false;
      const error = value;
      value = undefined;
      throw error;
    },
    run: (step) => {
      try {
        step();
      } catch (error) {
        if (!caught) {
          caught = true;
          value = error;
        }
      }
    },
  };
}
