import type { Cleanup } from '../core/types.js';
import { assertCurrentOwnerActive } from '../internal/owner.js';
import { enhance, type VoidDomSetup } from './enhance.js';

type MountRoot = ParentNode & {
  replaceChildren(): void;
};

/**
 * Creates an owned DOM root. Unlike `enhance()`, `mount()` assumes the
 * caller's setup owns the container contents, so existing children are
 * cleared first. Build the structure with `document.createElement` or by
 * cloning a `<template>`, then bind it; register teardown with `onCleanup()`.
 * Setup is synchronous and must not return a PromiseLike value.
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
export function mount<T extends MountRoot, Result>(
  root: T,
  setup: ((root: T) => Result) &
    ([Result] extends [never]
      ? unknown
      : Result extends PromiseLike<unknown>
        ? never
        : unknown),
): Cleanup {
  assertCurrentOwnerActive();
  root.replaceChildren();
  return enhance(root, setup as VoidDomSetup<T>);
}
