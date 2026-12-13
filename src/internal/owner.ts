import type { Cleanup } from '../core/types.js';
import {
  getActiveOwner,
  runInNeutralContext,
  runWithOwnerContext,
} from './execution-context.js';

// Sentinel for "no error captured yet". Thrown values are arbitrary and include
// `undefined`, so the absence of an error must stay distinct from a captured
// `undefined`; a plain `firstError !== undefined` check would silently swallow
// a `throw undefined` from a cleanup.
const NO_ERROR: unique symbol = Symbol('domjuggler.noError');

// Keeps the first captured error across a best-effort teardown sequence; later
// errors are dropped once one is held.
function captureFirstError(firstError: unknown, error: unknown): unknown {
  return firstError === NO_ERROR ? error : firstError;
}

// Rethrows the first captured error, treating the NO_ERROR sentinel as "none".
function rethrowFirstError(firstError: unknown): void {
  if (firstError !== NO_ERROR) {
    throw firstError;
  }
}

export interface Owner {
  // Detached slots become undefined tombstones so sibling removal never
  // rescans or reshuffles the array; compactChildren() reclaims them.
  readonly children: (Owner | undefined)[];
  readonly cleanups: Cleanup[];
  readonly finalizers: Cleanup[];
  parent: Owner | null;
  childTombstones: number;
  disposed: boolean;
  // This owner's slot in parent.children, kept current by push and
  // compaction; -1 once detached or when there is no parent.
  parentIndex: number;
}

const disposedOwnerError =
  'Cannot create or register owned work after its owner has been disposed.';

function assertOwnerActive(owner: Owner): void {
  if (owner.disposed) {
    throw new Error(disposedOwnerError);
  }
}

export function getOwner(): Owner | null {
  return getActiveOwner<Owner>();
}

// Validates ambient ownership before a caller performs work that cannot be
// registered atomically afterward. Ownerless APIs remain valid; only a
// disposed owner still present in the synchronous context is rejected.
export function assertCurrentOwnerActive(): Owner | null {
  const currentOwner = getOwner();

  if (currentOwner) {
    assertOwnerActive(currentOwner);
  }

  return currentOwner;
}

export function createOwner(parent?: Owner | null): Owner {
  const currentOwner = getOwner();
  const usesCurrentOwner = parent === undefined;
  const candidateParent = usesCurrentOwner ? currentOwner : parent;

  if (candidateParent) {
    assertOwnerActive(candidateParent);
  }

  const activeParent = candidateParent;
  const owner: Owner = {
    childTombstones: 0,
    children: [],
    cleanups: [],
    disposed: false,
    finalizers: [],
    parent: activeParent,
    parentIndex: activeParent ? activeParent.children.length : -1,
  };

  activeParent?.children.push(owner);

  return owner;
}

export function runWithOwner<T>(owner: Owner | null, fn: () => T): T {
  if (owner) {
    assertOwnerActive(owner);
  }

  return runWithOwnerContext(owner, fn);
}

export function runCleanup(cleanup: Cleanup): void {
  runInNeutralContext(cleanup);
}

export function addOwnerCleanup(owner: Owner, cleanup: Cleanup): void {
  assertOwnerActive(owner);

  owner.cleanups.push(cleanup);
}

export function addCleanupToCurrentOwner(cleanup: Cleanup): void {
  const currentOwner = getOwner();

  if (!currentOwner) {
    return;
  }

  assertOwnerActive(currentOwner);
  currentOwner.cleanups.push(cleanup);
}

export function addOwnerFinalizer(owner: Owner, finalizer: Cleanup): void {
  assertOwnerActive(owner);
  owner.finalizers.push(finalizer);
}

export function clearOwner(owner: Owner): void {
  if (owner.disposed) {
    return;
  }

  let firstError: unknown = NO_ERROR;

  firstError = disposeChildren(owner, firstError);
  firstError = runCleanupList(owner.cleanups, firstError);

  rethrowFirstError(firstError);
}

// Module-scope factory for the dispose handles root() and effect() return, so
// the closure's scope chain holds only `owner`, never the caller's callback.
// Built inline next to that callback, the two would share one retained
// context on V8, and a retained handle would pin the whole callback and
// everything it closed over.
export function disposerFor(owner: Owner): Cleanup {
  return () => {
    disposeOwner(owner);
  };
}

// A repeated call while this owner tears down does nothing: the teardown in
// progress finishes it.
export function disposeOwner(owner: Owner): void {
  if (!owner.disposed) {
    finishOwner(owner);
  }
}

// Runs whatever teardown is left. A cleanup may dispose an ancestor while this
// owner is still tearing down; teardown stays LIFO only if the ancestor
// finishes this owner before running its own cleanups. So disposeChildren()
// calls this even for a child already tearing down, the owner stays attached
// to its parent until the end, and every list is drained by popping.
function finishOwner(owner: Owner): void {
  owner.disposed = true;

  let firstError: unknown = NO_ERROR;

  // Finalizers run first so graph nodes leave the dependency network before
  // child owners or user cleanups can trigger more reactive work.
  firstError = runCleanupList(owner.finalizers, firstError);
  firstError = disposeChildren(owner, firstError);
  firstError = runCleanupList(owner.cleanups, firstError);
  detachOwner(owner);

  rethrowFirstError(firstError);
}

// O(1) sibling detachment: tombstone the owner's known slot instead of
// scanning and splicing the shared array, so disposing N siblings one by one
// stays linear overall instead of quadratic.
function detachOwner(owner: Owner): void {
  const parent = owner.parent;
  const index = owner.parentIndex;

  // A retained disposer may retain this owner after disposal. Sever the
  // back-reference as part of detachment so it cannot pin the former ancestor
  // tree in memory.
  owner.parent = null;
  owner.parentIndex = -1;

  if (!parent || index < 0) {
    return;
  }

  if (parent.children[index] === owner) {
    parent.children[index] = undefined;
    parent.childTombstones += 1;
    compactChildren(parent);
  }
}

// Amortized reclamation: once tombstones dominate, rewrite the array in one
// linear pass, preserving creation order and each survivor's parentIndex. The
// size floor avoids churn on small arrays.
function compactChildren(parent: Owner): void {
  const children = parent.children;

  if (
    parent.childTombstones <= 4 ||
    parent.childTombstones * 2 <= children.length
  ) {
    return;
  }

  let write = 0;

  for (let read = 0; read < children.length; read += 1) {
    const child = children[read];

    if (child) {
      child.parentIndex = write;
      children[write] = child;
      write += 1;
    }
  }

  children.length = write;
  parent.childTombstones = 0;
}

// Newest first. A child keeps its slot until its own teardown empties it, so
// if a cleanup disposes an ancestor partway through, the ancestor still finds
// the child and finishes it first. Afterwards the last slot holds the same
// value only if it was already empty or the child could not finish (a stack
// overflow throws before detachOwner()); popping it either way means teardown
// always ends. Popped slots stay counted in childTombstones until the reset
// below, which at worst makes compaction run early.
function disposeChildren(owner: Owner, firstError: unknown): unknown {
  const children = owner.children;

  while (children.length > 0) {
    const child = children[children.length - 1];

    if (child) {
      try {
        finishOwner(child);
      } catch (error) {
        firstError = captureFirstError(firstError, error);
      }
    }

    if (children[children.length - 1] === child) {
      children.pop();
    }
  }

  owner.childTombstones = 0;

  return firstError;
}

function runCleanupList(cleanups: Cleanup[], firstError: unknown): unknown {
  while (cleanups.length > 0) {
    try {
      const cleanup = cleanups.pop();

      if (cleanup) {
        // Teardown is not part of whichever computation or owner happened to
        // trigger it. Reads must not become ambient dependencies, and owned
        // cleanup registration follows the same silent-no-op rule as an
        // onCleanup() call outside any owner. This applies equally to graph
        // finalizers and user cleanups because both pass through this list.
        runCleanup(cleanup);
      }
    } catch (error) {
      firstError = captureFirstError(firstError, error);
    }
  }

  return firstError;
}
