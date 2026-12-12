import { onCleanup } from '../core/cleanup.js';
import { root } from '../core/root.js';
import type { Cleanup } from '../core/types.js';
import { untrack } from '../core/untrack.js';
import { runInNeutralContext } from '../internal/execution-context.js';
import { isPlainDocumentFragment } from '../internal/fragment.js';
import {
  assertCurrentOwnerActive,
  type Owner,
  runWithOwner,
} from '../internal/owner.js';
import { assertSynchronousResult } from '../internal/utils.js';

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

/**
 * What a region render callback may return: any `DomContent`, or nothing at
 * all — as a separately declared function with no `return` does.
 *
 * This alias is for annotating your own builders. `when()` and `each()` accept
 * any such callback directly and never require it. Annotate the *content* a
 * builder produces with `DomContent`; use this only for the return position.
 */
export type DomContentResult =
  // biome-ignore lint/suspicious/noConfusingVoidType: `void` is load-bearing in this callback return. Narrowing it to `undefined` rejects a separately declared builder whose body has no `return`, which the region docs present as the way to render nothing.
  DomContent | void;

/** Shared options for anchored region operators (`when`/`each`). */
export interface RegionOptions {
  // `| undefined` so callers compiling with `exactOptionalPropertyTypes` can
  // forward an optional node; an explicit `undefined` behaves as omitted.
  /**
   * Insert the region before this existing child of `parent`. When omitted
   * the region is appended to the end of `parent`.
   */
  before?: Node | null | undefined;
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
}

// Inserts paired comment anchors into `parent`. Region content lives between
// them, so the operator owns a precise slice of the DOM without disturbing the
// surrounding server-rendered markup.
export function createAnchors(
  parent: Node,
  label: string,
  before?: Node | null,
): RegionAnchors {
  // A region tracks its parent and its rendered nodes for as long as it lives,
  // so the parent has to stay the real container. An ordinary DocumentFragment
  // does not: inserting it moves the anchors out and leaves the fragment empty,
  // after which every later swap targets a container that no longer holds them.
  // Rejecting it here turns a silent, permanent corruption — an opaque
  // NotFoundError, or reordered rows resurrecting disposed nodes — into one
  // error at the call site. A ShadowRoot never empties, so it stays valid.
  if (isPlainDocumentFragment(parent)) {
    throw new Error(
      `${label}() cannot anchor to a DocumentFragment: inserting the fragment ` +
        'moves the region out of it, leaving the region pointing at an empty ' +
        'container. Insert the fragment first and anchor to its parent, or ' +
        'anchor to an element inside it.',
    );
  }

  const start = document.createComment(label);
  const end = document.createComment(`/${label}`);
  const reference = before ?? null;

  parent.insertBefore(start, reference);
  parent.insertBefore(end, reference);

  return {
    end,
    removeAnchors: removerFor([start, end]),
  };
}

// Moves an already-rendered scope's nodes so they sit immediately before
// `reference`, preserving their relative order. Native moveBefore() keeps the
// state of connected elements (focus, animations, media, iframes) intact.
// Safari/WebKit does not support it yet, so insertBefore() remains the ordering
// fallback there.
//
// A moved custom element's lifecycle callbacks run synchronously inside the
// move. They run ownerless, like an on() handler, so a scope the element
// creates there is not adopted by the list's controlling effect, which
// disposes its owned work on every rerun. They may also dispose the region, so
// the move stops once `shouldCommit` turns false, before it touches nodes that
// are gone; the controlling effect then rolls back the attempt.
export function moveBefore(
  parent: Node,
  scope: RegionScope,
  reference: Node | null,
  shouldCommit: () => boolean,
): void {
  const statePreservingMove = (
    parent as Node & {
      moveBefore?: (node: Node, child: Node | null) => void;
    }
  ).moveBefore;

  runInNeutralContext(() => {
    for (const node of scope.nodes) {
      if (!shouldCommit()) {
        return;
      }

      if (typeof statePreservingMove === 'function') {
        try {
          statePreservingMove.call(parent, node, reference);
          continue;
        } catch {
          // External DOM code may have detached or reparented a tracked node,
          // which violates moveBefore()'s same-root constraint. Fall through
          // to the tolerant insertion path so keyed ordering can recover.
        }
      }

      parent.insertBefore(node, reference);
    }
  });
}

// A named form control can shadow remove, parentNode or removeChild.
// Use the element prototype only when the node's own method is shadowed.
// Text and comment nodes keep their native remove().
function detach(node: Node): void {
  const child = node as ChildNode;
  if (typeof child.remove === 'function') {
    child.remove();
  } else {
    Element.prototype.remove.call(child);
  }
}

// Module-scope factory: the removal cleanup outlives the render call and is
// held by the scope's owner for as long as the row/branch is mounted. Building
// it inline would put it in the same context as `render`, so a live scope would
// pin the render thunk and everything it closed over (the item, the caller's
// locals) until disposal.
function removerFor(nodes: readonly Node[]): Cleanup {
  return () => {
    for (const node of nodes) {
      detach(node);
    }
  };
}

// Renders content inside a fresh child owner of the region owner, inserts the
// produced nodes before `reference`, and registers node removal as an owner
// cleanup so disposing the scope (directly or via the region owner) detaches
// the DOM. If `shouldCommit` becomes false during render or insertion, the new
// scope is disposed, taking any nodes it inserted with it, and null is
// returned. Callers must already be in an untracked context; the render itself
// never subscribes the controlling effect.
export function renderScope(
  regionOwner: Owner | null,
  parent: Node,
  reference: Node | null,
  render: () => DomContentResult,
  shouldCommit: () => boolean,
): RegionScope | null {
  return runWithOwner(regionOwner, () =>
    root((dispose) => {
      const content = untrack(render);

      // `DomContentResult` admits `void` so a declared builder with no `return`
      // compiles, which also lets an async builder through behind a
      // `() => void` annotation. Reject it here — and observe its rejection —
      // or its Promise reaches insertBefore() as an opaque "parameter 1 is not
      // of type 'Node'" TypeError, with the builder's own failure surfacing
      // separately as an unhandled rejection the caller cannot catch. Same
      // guard, and the same reasoning, as the `enhance()`/`mount()` setup.
      assertSynchronousResult(content, 'when()/each() builder');

      // A builder may legitimately return nothing, so normalise `void` to
      // `null` here; the content path below deals in `DomContent` only.
      const nodes = toNodeArray(content ?? null);

      if (!shouldCommit()) {
        dispose();
        return null;
      }

      // Removal covers only what this scope inserted, registered before the
      // first insertion so a mid-insertion failure still detaches those nodes
      // when root() disposes the owner. A node the builder returned from
      // elsewhere in the page is never removed by a failed insertion.
      const inserted: Node[] = [];
      onCleanup(removerFor(inserted));

      // A custom element's callbacks run inside insertBefore() and
      // remove(). They run ownerless, like an on() handler, so a scope
      // the element starts there is its own rather than this scope's. They
      // may also dispose the region or an enclosing scope, so stop before the
      // next insertion needs anchors that may be gone. An enclosing disposal
      // tears this scope down before `node` is recorded, so remove it here
      // too.
      const committed = runInNeutralContext(() => {
        for (const node of nodes) {
          parent.insertBefore(node, reference);
          inserted.push(node);

          if (!shouldCommit()) {
            dispose();
            detach(node);
            return false;
          }
        }

        return true;
      });

      return committed ? { dispose, nodes: inserted } : null;
    }),
  );
}

// Captures the owner active at region-creation time. Branch/item scopes are
// parented here (not to the controlling effect) so they survive effect reruns
// and are torn down when the surrounding scope disposes.
export { assertCurrentOwnerActive as captureRegionOwner };
