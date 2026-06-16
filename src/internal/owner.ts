import type { Cleanup } from '../core/types.js';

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
  readonly children: Owner[];
  readonly cleanups: Cleanup[];
  readonly finalizers: Cleanup[];
  readonly parent: Owner | null;
  disposed: boolean;
}

let currentOwner: Owner | null = null;

export function getOwner(): Owner | null {
  return currentOwner;
}

export function createOwner(parent: Owner | null = currentOwner): Owner {
  const activeParent = parent && !parent.disposed ? parent : null;
  const owner: Owner = {
    children: [],
    cleanups: [],
    disposed: false,
    finalizers: [],
    parent: activeParent,
  };

  activeParent?.children.push(owner);

  return owner;
}

export function runWithOwner<T>(owner: Owner | null, fn: () => T): T {
  const previousOwner = currentOwner;
  currentOwner = owner && !owner.disposed ? owner : null;

  try {
    return fn();
  } finally {
    currentOwner = previousOwner;
  }
}

export function addOwnerCleanup(owner: Owner, cleanup: Cleanup): void {
  if (!owner.disposed) {
    owner.cleanups.push(cleanup);
  }
}

export function addCleanupToCurrentOwner(cleanup: Cleanup): void {
  if (currentOwner && !currentOwner.disposed) {
    currentOwner.cleanups.push(cleanup);
  }
}

export function addOwnerFinalizer(owner: Owner, finalizer: Cleanup): void {
  if (!owner.disposed) {
    owner.finalizers.push(finalizer);
  }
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

export function disposeOwner(owner: Owner): void {
  if (owner.disposed) {
    return;
  }

  owner.disposed = true;
  detachOwner(owner);

  let firstError: unknown = NO_ERROR;

  // Finalizers run first so graph nodes leave the dependency network before
  // child owners or user cleanups can trigger more reactive work.
  firstError = runCleanupList(owner.finalizers, firstError);
  firstError = disposeChildren(owner, firstError);
  firstError = runCleanupList(owner.cleanups, firstError);

  rethrowFirstError(firstError);
}

export function runCleanups(cleanups: Cleanup[]): void {
  rethrowFirstError(runCleanupList(cleanups, NO_ERROR));
}

function detachOwner(owner: Owner): void {
  const parent = owner.parent;

  if (!parent) {
    return;
  }

  const index = parent.children.indexOf(owner);

  if (index >= 0) {
    parent.children.splice(index, 1);
  }
}

function disposeChildren(owner: Owner, firstError: unknown): unknown {
  const children = owner.children.splice(0);

  for (let index = children.length - 1; index >= 0; index -= 1) {
    const child = children[index];

    if (!child) {
      continue;
    }

    try {
      disposeOwner(child);
    } catch (error) {
      firstError = captureFirstError(firstError, error);
    }
  }

  return firstError;
}

function runCleanupList(cleanups: Cleanup[], firstError: unknown): unknown {
  while (cleanups.length > 0) {
    try {
      cleanups.pop()?.();
    } catch (error) {
      firstError = captureFirstError(firstError, error);
    }
  }

  return firstError;
}
