import { describe, expect, test } from 'vitest';
import { root } from '../../src/core/index.js';
import type { Cleanup } from '../../src/core/types.js';
import { each, when } from '../../src/dom/index.js';
import { createIslandRuntime } from '../../src/islands/index.js';

const gc = (globalThis as { gc?: () => void }).gc;

async function isCollected(ref: WeakRef<object>): Promise<boolean> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
    gc?.();

    if (ref.deref() === undefined) {
      return true;
    }
  }

  return false;
}

interface FakeDom {
  childCount: () => number;
  document: Pick<Document, 'createComment'>;
  node: (payload?: object, nodeType?: number) => Node;
  parent: Node;
}

function createFakeDom(): FakeDom {
  const children: Node[] = [];

  const node = (payload?: object, nodeType = 1): Node => {
    const fake = {
      childNodes: [] as Node[],
      nodeType,
      payload,
      remove: () => {
        const index = children.indexOf(fake as unknown as Node);

        if (index >= 0) {
          children.splice(index, 1);
        }
      },
    };

    return fake as unknown as Node;
  };

  const parent = {
    childNodes: children,
    insertBefore: (child: Node, reference: Node | null) => {
      const currentIndex = children.indexOf(child);

      if (currentIndex >= 0) {
        children.splice(currentIndex, 1);
      }

      const referenceIndex =
        reference === null ? -1 : children.indexOf(reference);
      children.splice(
        referenceIndex < 0 ? children.length : referenceIndex,
        0,
        child,
      );

      return child;
    },
    nodeType: 1,
  } as unknown as Node;

  return {
    childCount: () => children.length,
    document: {
      createComment: () => node(undefined, 8) as Comment,
    },
    node,
    parent,
  };
}

function withFakeDocument<Result>(
  fakeDocument: Pick<Document, 'createComment'>,
  run: () => Result,
): Result {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: fakeDocument,
  });

  try {
    return run();
  } finally {
    if (previous) {
      Object.defineProperty(globalThis, 'document', previous);
    } else {
      Reflect.deleteProperty(globalThis, 'document');
    }
  }
}

function createFakeIsland(): Element & ParentNode {
  return {
    getAttribute: (name: string) =>
      name === 'data-island' ? 'retention-test' : null,
    matches: () => true,
    nodeType: 1,
    querySelectorAll: () => [],
  } as unknown as Element & ParentNode;
}

describe('retained cleanup handles', () => {
  test.skipIf(typeof gc !== 'function')(
    'a retained when() handle does not pin a branch after owner disposal',
    async () => {
      let cleanup!: Cleanup;

      const ref = (() => {
        const dom = createFakeDom();

        return withFakeDocument(dom.document, () => {
          const token = { region: 'when' };
          const disposeOwner = root((dispose) => {
            cleanup = when(dom.parent, true, () => dom.node(token));
            return dispose;
          });

          disposeOwner();
          expect(dom.childCount()).toBe(0);
          return new WeakRef(token);
        });
      })();

      expect(await isCollected(ref)).toBe(true);
      expect(() => cleanup()).not.toThrow();
    },
  );

  test.skipIf(typeof gc !== 'function')(
    'an explicitly called when() handle releases render-captured data',
    async () => {
      let cleanup!: Cleanup;

      const ref = (() => {
        const dom = createFakeDom();

        return withFakeDocument(dom.document, () => {
          const token = { region: 'standalone-when' };
          cleanup = when(dom.parent, true, () => dom.node(token));
          cleanup();
          expect(dom.childCount()).toBe(0);
          return new WeakRef(token);
        });
      })();

      expect(await isCollected(ref)).toBe(true);
      expect(() => cleanup()).not.toThrow();
    },
  );

  test.skipIf(typeof gc !== 'function')(
    'a retained each() handle does not pin rows after owner disposal',
    async () => {
      let cleanup!: Cleanup;

      const ref = (() => {
        const dom = createFakeDom();

        return withFakeDocument(dom.document, () => {
          const item = { id: 1 };
          const disposeOwner = root((dispose) => {
            cleanup = each(
              dom.parent,
              [item],
              (value) => value.id,
              (value) => dom.node(value),
            );
            return dispose;
          });

          disposeOwner();
          expect(dom.childCount()).toBe(0);
          return new WeakRef(item);
        });
      })();

      expect(await isCollected(ref)).toBe(true);
      expect(() => cleanup()).not.toThrow();
    },
  );

  test.skipIf(typeof gc !== 'function')(
    'a called scan cleanup does not pin discovered elements',
    async () => {
      const runtime = createIslandRuntime({
        resolve: async () => ({ init: () => undefined }),
      });
      let cleanup!: Cleanup;

      const ref = (() => {
        const element = createFakeIsland();
        cleanup = runtime.scan(element);
        cleanup();
        return new WeakRef(element);
      })();

      expect(await isCollected(ref)).toBe(true);
      expect(typeof cleanup).toBe('function');
      expect(typeof runtime.destroy).toBe('function');
    },
  );

  test.skipIf(typeof gc !== 'function')(
    'destroy() releases elements captured by retained scan handles',
    async () => {
      const runtime = createIslandRuntime({
        resolve: async () => ({ init: () => undefined }),
      });
      let cleanup!: Cleanup;

      const ref = (() => {
        const element = createFakeIsland();
        cleanup = runtime.scan(element);
        runtime.destroy();
        return new WeakRef(element);
      })();

      expect(await isCollected(ref)).toBe(true);
      expect(() => cleanup()).not.toThrow();
    },
  );
});
