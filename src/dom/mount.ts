import type { Cleanup } from '../core/types.js';
import { type DomSetup, enhance, type VoidDomSetup } from './enhance.js';

type MountRoot = ParentNode & {
  replaceChildren(): void;
};

// Creates an owned DOM root. Unlike enhance(), mount() assumes the caller's
// setup owns the container contents, so existing children are cleared first.
export function mount<T extends MountRoot>(
  root: T,
  setup: VoidDomSetup<T>,
): Cleanup;
export function mount<T extends MountRoot>(
  root: T,
  setup: DomSetup<T>,
): Cleanup;
export function mount<T extends MountRoot>(
  root: T,
  setup: DomSetup<T> | VoidDomSetup<T>,
): Cleanup {
  root.replaceChildren();
  return enhance(root, setup as VoidDomSetup<T>);
}
