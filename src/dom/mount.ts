import type { Cleanup } from '../core/types.js';
import { runInNeutralContext } from '../internal/execution-context.js';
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
 * The returned cleanup stops owned work without clearing or restoring the
 * container. DOM appended directly by setup stays in place and inert; owned
 * `when()`/`each()` regions remove their content and anchors. Setup follows the
 * same rules as `enhance()` — synchronous and untracked, and only a returned
 * function counts as cleanup.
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
  // Removing a custom element runs its disconnectedCallback, which must not
  // inherit the caller's tracking or owner, like any DOM work the library does.
  runInNeutralContext(() => {
    root.replaceChildren();
  });
  return enhance(root, setup);
}
