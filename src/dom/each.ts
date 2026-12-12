import { onCleanup } from '../core/cleanup.js';
import { effect } from '../core/effect.js';
import { signal } from '../core/signal.js';
import type {
  Accessor,
  Cleanup,
  MaybeAccessor,
  Setter,
} from '../core/types.js';
import { untrack } from '../core/untrack.js';
import { createErrorSink, type ErrorSink } from '../internal/error-sink.js';
import { resolveValue } from '../internal/utils.js';
import {
  captureRegionOwner,
  createAnchors,
  type DomContentResult,
  moveBefore,
  type RegionOptions,
  type RegionScope,
  renderScope,
} from './region.js';

// A rendered list item: its identity key, owner scope (and DOM nodes), and the
// live item/index accessors passed to render. Setters replace their values as a
// keyed row is reused, so stale items are released instead of accumulating.
interface Row<Item, Key> {
  readonly key: Key;
  readonly setIndex: Setter<number>;
  readonly setItem: Setter<Item>;
  readonly scope: RegionScope;
}

type CreateRow<Item, Key> = (
  item: Item,
  index: number,
  rowKey: Key,
  reference: Node | null,
) => Row<Item, Key>;

const EACH_DISPOSED: unique symbol = Symbol('domjuggler.eachDisposed');

// Markers for mixed-middle slots that take no part in choosing stable rows:
// a new row or a reused row without nodes, and a reused row that external DOM
// code has partly detached.
const UNPLACED = -1;
const DETACHED = -2;

/**
 * Anchored keyed list region. Renders one scope per item of `list` (static or
 * reactive) between paired comment anchors, then reconciles on every change:
 * rows whose key persists keep their DOM (moved if needed), new keys mount,
 * and removed keys dispose. Identity comes from `key`, so each row is
 * rendered once and survives reorders. `render` receives live item and index
 * accessors: same-key replacements update the item accessor, and reorders
 * update the index accessor. Keys must be unique within the current list;
 * duplicates throw before reconciliation.
 *
 * Rendering is transactional. An initial failure removes all rows and anchors.
 * A later row-render failure is terminal for structural reconciliation: rows
 * from that attempt are disposed and the controlling effect stops, while
 * already-committed rows remain and keep updating their own bindings until the
 * region is disposed — recreate the region before retrying. A duplicate key, a
 * throwing list or key callback, or a throwing outgoing row cleanup on a later
 * update is terminal in the same way: it surfaces once, and later writes are
 * ignored without another error.
 *
 * Calling the returned cleanup from a list, key, render, or row-cleanup
 * callback, or from a custom element callback that inserting or moving a row
 * runs, stops reconciliation without a structural DOM error, rolling back rows
 * created earlier in that attempt; user cleanup errors still surface.
 *
 * Row construction runs untracked and may return a Node, a DocumentFragment, a
 * readonly array of nodes, or nothing. It must be synchronous: a
 * Promise-returning builder is rejected with a `TypeError`. Reactive data read
 * while building a node is *not* tracked — connect it through a DOM binding or
 * an explicit `effect()`.
 *
 * @param parent - The node the region's comment anchors are inserted into. It
 * must be a stable container: an ordinary `DocumentFragment` empties when it is
 * inserted, so it is rejected with an error rather than leaving the region
 * pointing at an empty parent. Fragments returned *from* `render` are
 * unaffected.
 * @param list - A static array or an accessor of items to render.
 * @param key - Returns a stable identity for an item.
 * @param render - Builds a row's content from live item/index accessors; runs
 * once per key.
 * @param options - `before` inserts the region before an existing child.
 * @returns An idempotent, owner-linked cleanup that disposes every row and
 * removes the anchors; after explicit or owner-driven teardown, later calls
 * are no-ops.
 *
 * @example
 * ```ts
 * const [todos, setTodos] = signal([{ id: 1, title: 'Ship' }]);
 *
 * each(listEl, todos, (todo) => todo.id, (todo) => {
 *   const item = document.createElement('li');
 *   text(item, () => todo().title);
 *   return item;
 * });
 * ```
 */
export function each<Item, Key>(
  parent: Node,
  list: MaybeAccessor<readonly Item[]>,
  key: (item: Item, index: number) => Key,
  render: (
    item: Accessor<Item>,
    index: Accessor<number>,
    key: Key,
  ) => DomContentResult,
  options?: RegionOptions,
): Cleanup {
  const regionOwner = captureRegionOwner();
  const { end, removeAnchors } = createAnchors(parent, 'each', options?.before);

  // Keep every potentially large reference behind one mutable state object.
  // The same teardown is both owner-linked and returned to standalone callers;
  // once either path runs, a retained handle keeps only this cleared shell.
  const state: {
    disposed: boolean;
    end: Node | null;
    key: ((item: Item, index: number) => Key) | undefined;
    list: MaybeAccessor<readonly Item[]> | undefined;
    parent: Node | null;
    regionOwner: ReturnType<typeof captureRegionOwner>;
    removeAnchors: Cleanup | undefined;
    render:
      | ((
          item: Accessor<Item>,
          index: Accessor<number>,
          key: Key,
        ) => DomContentResult)
      | undefined;
    rows: Row<Item, Key>[];
    stop: Cleanup | undefined;
  } = {
    disposed: false,
    end,
    key,
    list,
    parent,
    regionOwner,
    removeAnchors,
    render,
    rows: [],
    stop: undefined,
  };

  const createRow: CreateRow<Item, Key> = (item, index, rowKey, reference) => {
    if (state.disposed) {
      throw EACH_DISPOSED;
    }

    const parentNode = state.parent;
    const renderRow = state.render;

    if (!parentNode || !renderRow) {
      throw EACH_DISPOSED;
    }

    const [readItem, setItem] = signal(item);
    const [readIndex, setIndex] = signal(index);
    const scope = renderScope(
      state.regionOwner,
      parentNode,
      reference,
      () => renderRow(readItem, readIndex, rowKey),
      () => !state.disposed,
    );

    if (!scope) {
      throw EACH_DISPOSED;
    }

    return {
      key: rowKey,
      scope,
      setIndex,
      setItem,
    };
  };

  const disposeRegion = (): void => {
    if (state.disposed) {
      return;
    }

    state.disposed = true;

    const stop = state.stop;
    const anchors = state.removeAnchors;
    const rows = state.rows;
    state.stop = undefined;
    state.removeAnchors = undefined;
    state.rows = [];

    // Tear everything down best-effort, always removing the anchors, then
    // rethrow the first error.
    const sink = createErrorSink();

    if (stop) {
      sink.run(stop);
    }

    for (const row of rows) {
      sink.run(row.scope.dispose);
    }

    if (anchors) {
      sink.run(anchors);
    }

    // Sever render/data/DOM references even when a cleanup above throws.
    state.end = null;
    state.key = undefined;
    state.list = undefined;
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

      // While the region owner is being disposed, cleanups of rows and other
      // newer scopes run before this effect and this region's own teardown,
      // and a signal they write reruns it. Adding rows would throw out of the
      // disposal, and skipping the update would leave removed rows' bindings
      // live, so tear the region down now: see the matching guard in when().
      if (state.regionOwner?.disposed) {
        disposeRegion();
        return;
      }

      const items = resolveValue(state.list as MaybeAccessor<readonly Item[]>);

      if (state.disposed) {
        return;
      }

      untrack(() => {
        // Track only rows created by this attempt. If render throws, disposing
        // them restores the previously committed DOM and owner scopes.
        const createdRows: Row<Item, Key>[] = [];
        const createTrackedRow: CreateRow<Item, Key> = (...args) => {
          const row = createRow(...args);
          createdRows.push(row);
          return row;
        };
        const rollbackCreatedRows = (rollback: ErrorSink): void => {
          for (let index = createdRows.length - 1; index >= 0; index -= 1) {
            const row = createdRows[index];

            if (row) {
              rollback.run(row.scope.dispose);
            }
          }
        };

        const keyFn = state.key as (item: Item, index: number) => Key;
        const getKey = (item: Item, index: number): Key => {
          if (state.disposed) {
            throw EACH_DISPOSED;
          }

          const rowKey = keyFn(item, index);

          if (state.disposed) {
            throw EACH_DISPOSED;
          }

          return rowKey;
        };

        // Reconcile best-effort: a throwing row cleanup is collected so the DOM
        // update still completes, then surfaced once `rows` reflects the update.
        const sink = createErrorSink();

        try {
          const parentNode = state.parent as Node;
          const endNode = state.end as Node;

          const rows = reconcile(
            parentNode,
            endNode,
            state.rows,
            items,
            getKey,
            createTrackedRow,
            sink,
            // Moving a row runs its custom elements' callbacks, which may
            // dispose the region; moves stop once it is gone.
            () => !state.disposed,
          );

          if (state.disposed) {
            // A removed row's cleanup may dispose the region after replacement
            // rows rendered but before they were committed to state.rows.
            rollbackCreatedRows(sink);
          } else {
            state.rows = rows;
            createdRows.length = 0;

            // Commit live row values only after structural reconciliation
            // succeeds. The surrounding controlling effect defers dependent
            // work until this reconciliation completes. The item goes through
            // an updater so a function-valued item is stored, not called.
            for (let index = 0; index < rows.length; index += 1) {
              const row = rows[index] as Row<Item, Key>;
              row.setItem(() => items[index] as Item);
              row.setIndex(index);
            }
          }
        } catch (error) {
          if (error === EACH_DISPOSED) {
            // The internal sentinel is quiet, but user cleanup errors from
            // rolling back rows created earlier in this attempt still surface.
            rollbackCreatedRows(sink);
            sink.rethrow();
            return;
          }

          // Preserve a real key/render error even if rollback cleanup throws.
          const rollback = createErrorSink();
          rollbackCreatedRows(rollback);
          throw error;
        }

        sink.rethrow();
      });
    });
  } catch (error) {
    // Initial effect failure occurs before each() can return its cleanup. Roll
    // back every committed scope and both anchors here so standalone use cannot
    // leak DOM or reactive work.
    try {
      disposeRegion();
    } catch {
      // Preserve the initial render error over rollback failures.
    }
    throw error;
  }

  return disposeRegion;
}

// Returns the DOM node that should follow the row at `index` — the first node
// of the next non-empty row to its right, or the region's end anchor. Used as
// the insertion reference when placing rows right-to-left.
function refAfter<Item, Key>(
  result: (Row<Item, Key> | undefined)[],
  index: number,
  end: Node,
): Node {
  for (let next = index + 1; next < result.length; next += 1) {
    const node = result[next]?.scope.nodes[0];

    if (node) {
      return node;
    }
  }

  return end;
}

function isAttached(parent: Node, nodes: readonly Node[]): boolean {
  for (const node of nodes) {
    if (node.parentNode !== parent) {
      return false;
    }
  }

  return true;
}

// Marks one longest strictly increasing subsequence of the non-negative
// entries of `sources` (patience sorting, O(n log n)). Applied to the old
// positions of the reused rows in their new order, it picks the most rows that
// can keep their DOM in place, so every other reused row moves exactly once.
function longestIncreasingSubsequence(sources: readonly number[]): boolean[] {
  const inSubsequence = sources.map(() => false);
  // Slot whose value ends the best subsequence of each length found so far.
  const tails: number[] = [];
  const previous = sources.map(() => -1);

  for (let slot = 0; slot < sources.length; slot += 1) {
    const value = sources[slot] as number;

    if (value < 0) {
      continue;
    }

    let low = 0;
    let high = tails.length;

    while (low < high) {
      const middle = (low + high) >> 1;

      if ((sources[tails[middle] as number] as number) < value) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }

    if (low > 0) {
      previous[slot] = tails[low - 1] as number;
    }

    tails[low] = slot;
  }

  let slot = tails.length > 0 ? (tails[tails.length - 1] as number) : -1;

  while (slot >= 0) {
    inSubsequence[slot] = true;
    slot = previous[slot] as number;
  }

  return inSubsequence;
}

// Keyed reconciliation: synchronise the common start and end, then reconcile
// the middle through a keyed map. Reused middle rows on a longest increasing
// subsequence of their old positions keep their DOM where it is, so only rows
// whose relative order changed are moved — none at all for pure insertions and
// removals — and new rows are inserted once, straight into place.
function reconcile<Item, Key>(
  parent: Node,
  end: Node,
  oldRows: Row<Item, Key>[],
  items: readonly Item[],
  keyFn: (item: Item, index: number) => Key,
  createRow: CreateRow<Item, Key>,
  sink: ErrorSink,
  isLive: () => boolean,
): Row<Item, Key>[] {
  const newLength = items.length;
  const newKeys: Key[] = [];
  const uniqueKeys = new Set<Key>();

  // An index loop, not items.map(), which skips the holes of a sparse array
  // and would leave those rows keyless. A hole is an `undefined` item, as in
  // the rest of reconciliation.
  for (let index = 0; index < newLength; index += 1) {
    const rowKey = keyFn(items[index] as Item, index);

    if (uniqueKeys.has(rowKey)) {
      throw new Error(
        `each() keys must be unique; duplicate key at index ${index}.`,
      );
    }

    uniqueKeys.add(rowKey);
    newKeys.push(rowKey);
  }

  const result: (Row<Item, Key> | undefined)[] = Array.from(
    { length: newLength },
    () => undefined,
  );

  let i = 0;
  let oldEnd = oldRows.length - 1;
  let newEnd = newLength - 1;

  // 1. Sync from the start: reuse leading rows whose key is unchanged and
  //    whose nodes are still attached to `parent`.
  while (i <= oldEnd && i <= newEnd) {
    const oldRow = oldRows[i];

    if (
      oldRow === undefined ||
      oldRow.key !== newKeys[i] ||
      !isAttached(parent, oldRow.scope.nodes)
    ) {
      break;
    }

    result[i] = oldRow;
    i += 1;
  }

  // 2. Sync from the end: reuse trailing rows whose key is unchanged and
  //    whose nodes are still attached to `parent`.
  while (i <= oldEnd && i <= newEnd) {
    const oldRow = oldRows[oldEnd];

    if (
      oldRow === undefined ||
      oldRow.key !== newKeys[newEnd] ||
      !isAttached(parent, oldRow.scope.nodes)
    ) {
      break;
    }

    result[newEnd] = oldRow;
    oldEnd -= 1;
    newEnd -= 1;
  }

  if (i > oldEnd) {
    // 3. Only new rows remain: mount them before the synced tail (or the end).
    const reference = refAfter(result, newEnd, end);

    for (let index = i; index <= newEnd; index += 1) {
      result[index] = createRow(
        items[index] as Item,
        index,
        newKeys[index] as Key,
        reference,
      );
    }
  } else if (i > newEnd) {
    // 4. Only old rows remain: dispose them.
    for (let index = i; index <= oldEnd; index += 1) {
      const removed = oldRows[index];

      if (removed) {
        sink.run(removed.scope.dispose);
      }
    }
  } else {
    // 5. Mixed middle: map remaining new keys, reuse matching old rows, create
    //    the new ones, then move only the reused rows that left relative
    //    order. Every move happens after every new row has rendered, and
    //    removed rows are disposed last, so a render failure leaves the
    //    previously committed list intact and in its old order.
    const keyToNewIndex = new Map<Key, number>();
    const removedRows: Row<Item, Key>[] = [];
    const middleLength = newEnd - i + 1;
    // Per middle slot: the old index of the row reused there, UNPLACED for a
    // new row or a reused row without nodes, or DETACHED.
    const sources = Array.from({ length: middleLength }, () => UNPLACED);
    let patched = 0;
    let lastNewIndex = -1;
    let crossed = false;

    for (let index = i; index <= newEnd; index += 1) {
      keyToNewIndex.set(newKeys[index] as Key, index);
    }

    for (let index = i; index <= oldEnd; index += 1) {
      const oldRow = oldRows[index];

      if (oldRow === undefined) {
        continue;
      }

      const newIndex =
        patched >= middleLength ? undefined : keyToNewIndex.get(oldRow.key);

      if (newIndex === undefined) {
        removedRows.push(oldRow);
        continue;
      }

      result[newIndex] = oldRow;
      patched += 1;

      const nodes = oldRow.scope.nodes;

      // A row that rendered no nodes has no position to keep or lose, so it
      // takes no part in choosing which rows stay.
      if (nodes.length === 0) {
        continue;
      }

      // External DOM code may have detached part of a row. Such a row cannot
      // anchor the others; it always moves, which reinserts it.
      if (!isAttached(parent, nodes)) {
        sources[newIndex - i] = DETACHED;
        continue;
      }

      sources[newIndex - i] = index;

      if (newIndex < lastNewIndex) {
        crossed = true;
      } else {
        lastNewIndex = newIndex;
      }
    }

    // Stable rows keep their DOM in place. Without a crossing, every reused
    // row already sits in relative order, so all of them are stable.
    const stable = crossed
      ? longestIncreasingSubsequence(sources)
      : sources.map((source) => source >= 0);

    // A new row goes in before the nearest stable row to its right that has
    // nodes, or before the synced tail. Stable rows never move, so that spot is
    // already final and the move pass below never has to touch a new row.
    // Carrying the reference leftward keeps this linear across runs of rows
    // that render no nodes.
    const tailReference = refAfter(result, newEnd, end);
    const createBefore: Node[] = [];
    let reference = tailReference;

    for (let index = newEnd; index >= i; index -= 1) {
      const row = result[index];
      const slot = index - i;

      if (row === undefined) {
        createBefore[slot] = reference;
      } else if (stable[slot]) {
        reference = row.scope.nodes[0] ?? reference;
      }
    }

    // Create the new rows in forward order so render runs in list order.
    for (let index = i; index <= newEnd; index += 1) {
      if (result[index] === undefined) {
        result[index] = createRow(
          items[index] as Item,
          index,
          newKeys[index] as Key,
          createBefore[index - i] as Node,
        );
      }
    }

    // Right-to-left, move each reused row that left relative order to just
    // before the row that now follows it. Stable and new rows are already in
    // place; they only carry the reference leftward.
    reference = tailReference;

    for (let index = newEnd; index >= i; index -= 1) {
      const row = result[index] as Row<Item, Key>;
      const source = sources[index - i] as number;

      if (source === DETACHED || (source >= 0 && !stable[index - i])) {
        moveBefore(parent, row.scope, reference, isLive);
      }

      reference = row.scope.nodes[0] ?? reference;
    }

    for (const removed of removedRows) {
      sink.run(removed.scope.dispose);
    }
  }

  return result as Row<Item, Key>[];
}
