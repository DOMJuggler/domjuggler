import type { Cleanup } from '../core/types.js';
import { type DomSetup, enhance, type VoidDomSetup } from './enhance.js';

type MountRoot = ParentNode & {
  replaceChildren(): void;
};

/**
 * Creates an owned DOM root. Unlike `enhance()`, `mount()` assumes the
 * caller's setup owns the container contents, so existing children are
 * cleared first. Build the structure with `document.createElement` or by
 * cloning a `<template>`, then bind it; register teardown with `onCleanup()`.
 *
 * @param root - The container whose contents the setup owns.
 * @param setup - Runs once with the (emptied) `root`.
 * @returns A cleanup that disposes the whole mounted scope.
 *
 * @example
 * ```ts
 * // <template id="card"><h2></h2></template> <div id="app"></div>
 * const card = document.querySelector<HTMLTemplateElement>('#card')!;
 * mount(document.querySelector('#app')!, (scope) => {
 *   scope.append(card.content.cloneNode(true));
 *   text(scope.querySelector('h2')!, title);
 * });
 * ```
 */
export function mount<T extends MountRoot>(
  root: T,
  setup: VoidDomSetup<T>,
): Cleanup;
/**
 * Creates an owned DOM root, clearing existing children first. The setup may
 * return its own cleanup; it runs before the reactive root is disposed.
 *
 * @param root - The container whose contents the setup owns.
 * @param setup - Runs once with the (emptied) `root`; may return a cleanup.
 * @returns A cleanup that runs the setup's cleanup, then disposes the root.
 */
export function mount<T extends MountRoot>(
  root: T,
  setup: DomSetup<T>,
): Cleanup;
// Implementation shared by both overloads.
export function mount<T extends MountRoot>(
  root: T,
  setup: DomSetup<T> | VoidDomSetup<T>,
): Cleanup {
  root.replaceChildren();
  return enhance(root, setup as VoidDomSetup<T>);
}
