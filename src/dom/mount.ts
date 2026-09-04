import type { Cleanup } from '../core/types.js';
import { assertCurrentOwnerActive } from '../internal/owner.js';
import { enhance, type SynchronousDomSetup } from './enhance.js';

type MountRoot = ParentNode & {
  replaceChildren(): void;
};

/**
 * Creates an owned DOM root. Unlike `enhance()`, setup owns the container
 * contents, so existing children are cleared first — build the structure with
 * `document.createElement` or by cloning a `<template>`, then bind it.
 *
 * The returned cleanup disposes that work but leaves the current children in
 * place and inert: it neither clears nor restores the container. Setup follows
 * the same rules as `enhance()` — synchronous, and only a returned function
 * counts as cleanup.
 *
 * @param root - The container whose contents the setup owns.
 * @param setup - Runs once with the (emptied) `root`.
 * @returns A cleanup that disposes the whole mounted scope.
 */
export function mount<T extends MountRoot, Result>(
  root: T,
  setup: SynchronousDomSetup<T, Result>,
): Cleanup {
  assertCurrentOwnerActive();
  root.replaceChildren();
  return enhance(root, setup);
}
