import { describe, expect, test } from 'vitest';
import {
  addOwnerCleanup,
  addOwnerFinalizer,
  createOwner,
  disposeOwner,
  runWithOwner,
} from '../../src/internal/owner.js';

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

function disposerFor(owner: ReturnType<typeof createOwner>): () => void {
  return () => disposeOwner(owner);
}

// Structural regressions for the tombstone layout that makes sibling
// detachment O(1): slot tombstoning, amortized compaction, and survivor order.
// These pin the data structure, not the complexity bound itself — a detach that
// kept the tombstone but added a linear scan would still pass — and never
// wall-clock time: timing evidence lives in bench/, which does not gate.
describe('owner detachment', () => {
  test('detaching one of many siblings tombstones its slot without reshuffling', () => {
    const parent = createOwner(null);
    const siblings = Array.from({ length: 1_000 }, () => createOwner(parent));
    const target = siblings[500];

    if (!target) {
      throw new Error('Expected the sibling to exist.');
    }

    const lengthBefore = parent.children.length;
    disposeOwner(target);

    // Below the compaction threshold the array is left in place: the slot is
    // tombstoned in O(1) instead of being scanned and spliced out.
    expect(parent.children.length).toBe(lengthBefore);
    expect(parent.children[500]).toBeUndefined();
    expect(parent.children[499]).toBe(siblings[499]);
    expect(parent.children[501]).toBe(siblings[501]);
    expect(target.parent).toBeNull();
  });

  test('individually disposing every child keeps the array linearly bounded', () => {
    const parent = createOwner(null);
    const total = 2_000;
    const children = Array.from({ length: total }, () => createOwner(parent));

    let cleanups = 0;

    for (const child of children) {
      addOwnerCleanup(child, () => {
        cleanups += 1;
      });
    }

    // Compaction is amortized: at every step the array may hold live children
    // plus at most half tombstones (and a small constant floor), so its length
    // stays within 2 * live + slack instead of remaining at `total` while
    // every removal rescans it.
    let worstSlack = 0;

    for (let index = 0; index < total; index += 1) {
      const child = children[index];

      if (child) {
        disposeOwner(child);
      }

      const live = total - index - 1;
      const bound = 2 * live + 10;

      if (parent.children.length > bound) {
        worstSlack = Math.max(worstSlack, parent.children.length - bound);
      }
    }

    expect(worstSlack).toBe(0);
    // The compaction floor may leave a handful of trailing tombstones, never
    // an array proportional to the disposed total.
    expect(parent.children.length).toBeLessThanOrEqual(4);
    expect(cleanups).toBe(total);
  });

  test('tombstoned siblings do not disturb LIFO disposal of the survivors', () => {
    const parent = createOwner(null);
    const order: string[] = [];
    const children = ['a', 'b', 'c', 'd', 'e'].map((name) => {
      const child = createOwner(parent);
      addOwnerFinalizer(child, () => {
        order.push(name);
      });
      return child;
    });

    const second = children[1];
    const fourth = children[3];

    if (!second || !fourth) {
      throw new Error('Expected both siblings to exist.');
    }

    disposeOwner(second);
    disposeOwner(fourth);
    disposeOwner(parent);

    // Individually disposed first, then the survivors in reverse creation
    // order when the parent goes down.
    expect(order).toEqual(['b', 'd', 'e', 'c', 'a']);
  });

  test('disposed owners reject explicit adoption and registration', () => {
    const parent = createOwner(null);
    Array.from({ length: 10 }, () => createOwner(parent));

    disposeOwner(parent);
    expect(parent.children).toHaveLength(0);

    const expected =
      'Cannot create or register owned work after its owner has been disposed.';

    expect(() => createOwner(parent)).toThrow(expected);
    expect(() => runWithOwner(parent, () => {})).toThrow(expected);
    expect(() => addOwnerCleanup(parent, () => {})).toThrow(expected);
    expect(() => addOwnerFinalizer(parent, () => {})).toThrow(expected);
    expect(parent.children).toHaveLength(0);
  });

  test.skipIf(typeof gc !== 'function')(
    'a retained disposed-child handle does not pin its former ancestor',
    async () => {
      let disposeChild!: () => void;

      const ancestorToken = await (async () => {
        const parent = createOwner(null);
        const child = createOwner(parent);
        const token = { marker: true };

        // Make the token reachable through the parent owner. Once the child is
        // disposed, the retained handle below must not preserve this path.
        addOwnerCleanup(parent, () => {
          Reflect.has(token, 'marker');
        });

        disposeChild = disposerFor(child);
        disposeChild();

        return new WeakRef(token);
      })();

      expect(await isCollected(ancestorToken)).toBe(true);

      // Keep the child disposer live through the assertion. If it retained the
      // child's former parent, the token above would still be strongly held.
      expect(typeof disposeChild).toBe('function');
    },
  );
});
