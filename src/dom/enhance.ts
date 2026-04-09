import { root as createRoot } from '../core/root.js';
import type { Cleanup } from '../core/types.js';
import { noop } from '../internal/utils.js';

// A setup function that receives a DOM root node and optionally returns a
// cleanup callback to tear down any bindings it created.
export type DomSetup<T extends ParentNode> = (root: T) => Cleanup | undefined;

// Binds a setup function to a DOM subtree inside a reactive root.
// The setup runs immediately and receives the DOM node. When the returned
// cleanup is called, it first runs the setup's own cleanup (if any) and
// then disposes the reactive root, releasing all effects and cleanups
// registered inside it.
export function enhance<T extends ParentNode>(
  root: T,
  setup: DomSetup<T>,
): Cleanup {
  return createRoot((dispose) => {
    const cleanup = setup(root) ?? noop;

    // Return a combined teardown: user cleanup first, then root disposal.
    return () => {
      cleanup();
      dispose();
    };
  });
}
