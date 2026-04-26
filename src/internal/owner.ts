import type { Cleanup } from '../core/types.js';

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

  let firstError: unknown;

  firstError = disposeChildren(owner, firstError);
  firstError = runCleanupList(owner.cleanups, firstError);

  if (firstError !== undefined) {
    throw firstError;
  }
}

export function disposeOwner(owner: Owner): void {
  if (owner.disposed) {
    return;
  }

  owner.disposed = true;
  detachOwner(owner);

  let firstError: unknown;

  // Finalizers run first so graph nodes leave the dependency network before
  // child owners or user cleanups can trigger more reactive work.
  firstError = runCleanupList(owner.finalizers, firstError);
  firstError = disposeChildren(owner, firstError);
  firstError = runCleanupList(owner.cleanups, firstError);

  if (firstError !== undefined) {
    throw firstError;
  }
}

export function runCleanups(cleanups: Cleanup[]): void {
  const firstError = runCleanupList(cleanups, undefined);

  if (firstError !== undefined) {
    throw firstError;
  }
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
      firstError ??= error;
    }
  }

  return firstError;
}

function runCleanupList(cleanups: Cleanup[], firstError: unknown): unknown {
  while (cleanups.length > 0) {
    try {
      cleanups.pop()?.();
    } catch (error) {
      firstError ??= error;
    }
  }

  return firstError;
}
