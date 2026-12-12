import { afterEach, describe, expect, test } from 'vitest';
import {
  batch,
  effect,
  memo,
  onCleanup,
  signal,
} from '../../src/core/index.js';
import { each, enhance, text, when } from '../../src/dom/index.js';

function el(tag: string, textContent?: string): HTMLElement {
  const node = document.createElement(tag);

  if (textContent !== undefined) {
    node.textContent = textContent;
  }

  return node;
}

// A custom element's lifecycle callbacks run synchronously inside the DOM call
// that connects or disconnects it, so these let a test run code inside a
// region's own insertBefore() or move.
let onLifecycle: ((node: Element) => void) | undefined;

afterEach(() => {
  onLifecycle = undefined;
});

class LifecycleElement extends HTMLElement {
  connectedCallback(): void {
    onLifecycle?.(this);
  }

  disconnectedCallback(): void {
    onLifecycle?.(this);
  }
}

customElements.define('regions-lifecycle', LifecycleElement);

function lifecycleElement(id = ''): HTMLElement {
  const node = document.createElement('regions-lifecycle');
  node.id = id;
  return node;
}

// The usual way to run domjuggler inside a custom element: a scope that lives
// while the element is connected.
class ScopedElement extends HTMLElement {
  source: () => unknown = () => '';
  stop: (() => void) | undefined;

  connectedCallback(): void {
    this.stop = enhance(this, () => {
      text(this, this.source);
    });
  }

  disconnectedCallback(): void {
    this.stop?.();
  }
}

customElements.define('regions-scoped', ScopedElement);

describe('when', () => {
  test('renders the active branch and swaps on toggle', () => {
    const root = el('main');
    const [open, setOpen] = signal(false);

    enhance(root, () => {
      when(
        root,
        open,
        () => el('p', 'open'),
        () => el('p', 'closed'),
      );
    });

    expect(root.querySelector('p')?.textContent).toBe('closed');

    setOpen(true);
    expect(root.querySelector('p')?.textContent).toBe('open');

    setOpen(false);
    expect(root.querySelector('p')?.textContent).toBe('closed');
  });

  test('renders nothing when false and no fallback is provided', () => {
    const root = el('main');
    const [show, setShow] = signal(true);

    enhance(root, () => {
      when(root, show, () => el('span', 'hi'));
    });

    expect(root.querySelector('span')?.textContent).toBe('hi');

    setShow(false);
    expect(root.querySelector('span')).toBeNull();

    setShow(true);
    expect(root.querySelector('span')?.textContent).toBe('hi');
  });

  test('declared builders that return nothing render and dispose cleanly', () => {
    // Companion to the typing regression in tests/unit/exports.test.ts: these
    // builders are declared rather than inline, which is the shape the return
    // types used to reject. Confirms the runtime always handled it — a `void`
    // return normalises to an empty node list, in both branch positions.
    function renderNothing() {}

    const root = el('main');
    const [open, setOpen] = signal(true);

    const stop = when(root, open, renderNothing, renderNothing);

    // Only the pair of comment anchors, no content, in either branch.
    expect(root.childNodes.length).toBe(2);

    setOpen(false);
    expect(root.childNodes.length).toBe(2);

    stop();
    expect(root.childNodes.length).toBe(0);
  });

  test('an async builder behind a () => void annotation is rejected', () => {
    // The cost of admitting `void` so declared no-return builders compile: an
    // async function is assignable to `() => void`, so the compile-time guard
    // that catches an explicit `Promise` return (see tests/unit/exports.test.ts)
    // cannot see this one. Without the runtime check the Promise reaches
    // insertBefore() as an opaque "parameter 1 is not of type 'Node'" TypeError
    // and the builder's own failure escapes as an unhandled rejection.
    const builder: () => void = async () => {
      throw new Error('builder failed');
    };

    const root = el('main');
    const [open] = signal(true);

    expect(() => when(root, open, builder)).toThrow(
      /must be synchronous and must not return a PromiseLike value/,
    );

    // A failed initial render tears the whole region down, anchors included.
    expect(root.childNodes.length).toBe(0);
  });

  test('an async fallback behind a () => void annotation is rejected', () => {
    const builder: () => void = async () => {
      throw new Error('fallback failed');
    };

    const root = el('main');
    const [open] = signal(false);

    expect(() => when(root, open, () => el('p', 'shown'), builder)).toThrow(
      /must be synchronous and must not return a PromiseLike value/,
    );

    expect(root.childNodes.length).toBe(0);
  });

  test('render may return an array of nodes', () => {
    const root = el('div');
    const [show, setShow] = signal(true);

    enhance(root, () => {
      when(root, show, () => [el('i', '1'), el('i', '2')]);
    });

    expect(
      [...root.querySelectorAll('i')].map((node) => node.textContent),
    ).toEqual(['1', '2']);

    setShow(false);
    expect(root.querySelectorAll('i').length).toBe(0);
  });

  test('render may return an array containing a fragment', () => {
    const root = el('div');
    const [show, setShow] = signal(true);

    enhance(root, () => {
      when(root, show, () => {
        const fragment = document.createDocumentFragment();
        fragment.append(el('i', '1'), el('i', '2'));
        return [fragment, el('i', '3')];
      });
    });

    // The fragment's adopted children are tracked, not the empty fragment.
    expect([...root.querySelectorAll('i')].map((n) => n.textContent)).toEqual([
      '1',
      '2',
      '3',
    ]);

    setShow(false);
    expect(root.querySelectorAll('i').length).toBe(0);
  });

  test('preserves surrounding markup and inserts before options.before', () => {
    const root = el('main');
    const header = el('header');
    const footer = el('footer');
    const [show, setShow] = signal(true);

    root.append(header, footer);

    enhance(root, () => {
      when(root, show, () => el('section'), undefined, { before: footer });
    });

    expect(
      [...root.children].map((child) => child.tagName.toLowerCase()),
    ).toEqual(['header', 'section', 'footer']);

    setShow(false);
    expect(
      [...root.children].map((child) => child.tagName.toLowerCase()),
    ).toEqual(['header', 'footer']);
  });

  test('swaps out a form whose controls are named remove and parentNode', () => {
    // Each control shadows the form's own property of that name.
    const root = el('main');
    const header = el('header');
    const form = el('form');
    const removeControl = el('button', 'Remove');
    const parentControl = el('input');
    const [show, setShow] = signal(true);

    removeControl.setAttribute('name', 'remove');
    parentControl.setAttribute('name', 'parentNode');
    form.append(removeControl, parentControl);
    root.append(header);

    const stop = enhance(root, () => {
      when(
        root,
        show,
        () => [form, document.createTextNode('tail')],
        () => el('p', 'fallback'),
      );
    });

    setShow(false);
    expect([...root.childNodes].map((node) => node.nodeName)).toEqual([
      'HEADER',
      '#comment',
      'P',
      '#comment',
    ]);

    stop();
    expect([...root.childNodes].map((node) => node.nodeName)).toEqual([
      'HEADER',
    ]);
  });

  test('swaps out a branch inside a form whose control is named removeChild', () => {
    // The control shadows the parent form's own removeChild() method.
    const form = el('form');
    const control = el('input');
    const [show, setShow] = signal(true);

    control.setAttribute('name', 'removeChild');
    form.append(control);

    const stop = enhance(form, () => {
      when(
        form,
        show,
        () => [el('div'), document.createTextNode('tail')],
        () => el('p', 'fallback'),
      );
    });

    setShow(false);
    expect([...form.childNodes].map((node) => node.nodeName)).toEqual([
      'INPUT',
      '#comment',
      'P',
      '#comment',
    ]);

    stop();
    expect([...form.childNodes].map((node) => node.nodeName)).toEqual([
      'INPUT',
    ]);
  });

  test('swapping disposes the previous branch scope', () => {
    const root = el('main');
    const [open, setOpen] = signal(true);
    const [count, setCount] = signal(0);
    const cleanups: string[] = [];
    let openRenders = 0;

    enhance(root, () => {
      when(
        root,
        open,
        () => {
          openRenders += 1;
          const node = el('p');
          text(node, () => `count ${count()}`);
          onCleanup(() => cleanups.push('open'));
          return node;
        },
        () => el('p', 'closed'),
      );
    });

    expect(root.querySelector('p')?.textContent).toBe('count 0');

    setCount(1);
    expect(root.querySelector('p')?.textContent).toBe('count 1');
    const openNode = root.querySelector('p');

    setOpen(false);
    expect(cleanups).toEqual(['open']);
    expect(root.querySelector('p')?.textContent).toBe('closed');

    // The disposed branch's text binding must no longer react.
    setCount(2);
    expect(openNode?.textContent).toBe('count 1');
    expect(root.querySelector('p')?.textContent).toBe('closed');

    setOpen(true);
    expect(openRenders).toBe(2);
    expect(root.querySelector('p')?.textContent).toBe('count 2');
  });

  test('does not re-render when an upstream change does not flip the branch', () => {
    const root = el('main');
    const [n, setN] = signal(0);
    let renders = 0;

    enhance(root, () => {
      when(
        root,
        () => n() > 5,
        () => {
          renders += 1;
          return el('p');
        },
      );
    });

    expect(renders).toBe(0);

    setN(1);
    expect(renders).toBe(0);

    setN(10);
    expect(renders).toBe(1);

    setN(11);
    expect(renders).toBe(1);
  });

  test('returned cleanup removes the branch and the anchors', () => {
    const root = el('main');
    const [open] = signal(true);

    const stop = when(root, open, () => el('p', 'x'));

    expect(root.querySelector('p')?.textContent).toBe('x');

    stop();
    expect(root.querySelector('p')).toBeNull();
    expect(root.childNodes.length).toBe(0);
  });

  test('disposing the enclosing scope tears down the region', () => {
    const root = el('main');
    const [open] = signal(true);
    const [count, setCount] = signal(0);
    let cleaned = false;

    const dispose = enhance(root, () => {
      when(root, open, () => {
        const node = el('p');
        text(node, () => String(count()));
        onCleanup(() => {
          cleaned = true;
        });
        return node;
      });
    });

    expect(root.querySelector('p')?.textContent).toBe('0');
    const node = root.querySelector('p');

    dispose();
    expect(cleaned).toBe(true);
    expect(root.querySelector('p')).toBeNull();
    expect(root.childNodes.length).toBe(0);

    setCount(5);
    expect(node?.textContent).toBe('0');
    expect(root.querySelector('p')).toBeNull();
  });

  test('condition accessor may dispose its own when() region', () => {
    const root = el('main');
    const [disposeNow, setDisposeNow] = signal(false);
    let renders = 0;
    let stop = (): void => undefined;

    stop = when(
      root,
      () => {
        const shouldDispose = disposeNow();

        if (shouldDispose) {
          stop();
        }

        return shouldDispose;
      },
      () => {
        renders += 1;
        return el('p', 'open');
      },
    );

    expect(() => setDisposeNow(true)).not.toThrow();
    expect(renders).toBe(0);
    expect(root.childNodes).toHaveLength(0);

    setDisposeNow(false);
    expect(renders).toBe(0);
  });

  test('render callback may dispose its own when() region', () => {
    const root = el('main');
    const [open, setOpen] = signal(false);
    let cleanups = 0;
    let renders = 0;
    let stop = (): void => undefined;

    stop = when(root, open, () => {
      renders += 1;
      onCleanup(() => {
        cleanups += 1;
      });
      stop();
      return el('p', 'open');
    });

    expect(() => setOpen(true)).not.toThrow();
    expect(renders).toBe(1);
    expect(cleanups).toBe(1);
    expect(root.childNodes).toHaveLength(0);

    setOpen(false);
    expect(renders).toBe(1);
  });

  test('render self-disposal surfaces incoming branch cleanup errors', () => {
    const root = el('main');
    const [open, setOpen] = signal(false);
    let cleanups = 0;
    let stop = (): void => undefined;

    stop = when(root, open, () => {
      onCleanup(() => {
        cleanups += 1;
        throw new Error('incoming branch rollback failed');
      });
      stop();
      return el('p', 'open');
    });

    expect(() => setOpen(true)).toThrow('incoming branch rollback failed');
    expect(cleanups).toBe(1);
    expect(root.childNodes).toHaveLength(0);

    setOpen(false);
    expect(cleanups).toBe(1);
  });

  test('fallback callback may dispose its own when() region', () => {
    const root = el('main');
    const [open, setOpen] = signal(true);
    let fallbackCleanups = 0;
    let fallbackRenders = 0;
    let openCleanups = 0;
    let stop = (): void => undefined;

    stop = when(
      root,
      open,
      () => {
        onCleanup(() => {
          openCleanups += 1;
        });
        return el('p', 'open');
      },
      () => {
        fallbackRenders += 1;
        onCleanup(() => {
          fallbackCleanups += 1;
        });
        stop();
        return el('p', 'closed');
      },
    );

    expect(() => setOpen(false)).not.toThrow();
    expect(openCleanups).toBe(1);
    expect(fallbackRenders).toBe(1);
    expect(fallbackCleanups).toBe(1);
    expect(root.childNodes).toHaveLength(0);

    setOpen(true);
    expect(fallbackRenders).toBe(1);
  });

  test('outgoing branch cleanup may dispose its own when() region', () => {
    const root = el('main');
    const [open, setOpen] = signal(true);
    let fallbackRenders = 0;
    let openCleanups = 0;
    let stop = (): void => undefined;

    stop = when(
      root,
      open,
      () => {
        onCleanup(() => {
          openCleanups += 1;
          stop();
        });
        return el('p', 'open');
      },
      () => {
        fallbackRenders += 1;
        return el('p', 'closed');
      },
    );

    expect(() => setOpen(false)).not.toThrow();
    expect(openCleanups).toBe(1);
    expect(fallbackRenders).toBe(0);
    expect(root.childNodes).toHaveLength(0);

    setOpen(true);
    expect(fallbackRenders).toBe(0);
  });

  test('a custom element callback run by inserting the branch may dispose its own when() region', () => {
    // The connectedCallback runs inside the insertBefore() that places the
    // branch's only node, so nothing after it checks again.
    const root = el('main');
    const [open, setOpen] = signal(false);
    const [count, setCount] = signal(0);
    let runs = 0;
    let stop = (): void => undefined;

    document.body.append(root);

    try {
      stop = when(root, open, () => {
        effect(() => {
          count();
          runs += 1;
        });
        return lifecycleElement();
      });
      onLifecycle = () => {
        onLifecycle = undefined;
        stop();
      };

      expect(() => setOpen(true)).not.toThrow();
      expect(root.childNodes).toHaveLength(0);

      // The rolled-back branch is disposed, not left running.
      setCount(1);
      expect(runs).toBe(1);
    } finally {
      root.remove();
    }
  });
});

interface ListHarness {
  created: string[];
  dispose: () => void;
  disposed: string[];
  nodeFor: (key: string) => Element | null;
  order: () => (string | null)[];
  root: HTMLElement;
  setItems: (items: readonly string[]) => readonly string[];
}

function setupList(initial: readonly string[]): ListHarness {
  const root = el('ul');
  const [items, setItems] = signal<readonly string[]>(initial);
  const created: string[] = [];
  const disposed: string[] = [];

  const dispose = enhance(root, () => {
    each(
      root,
      items,
      (item) => item,
      (item) => {
        const value = item();
        created.push(value);
        const li = el('li', value);
        li.dataset.key = value;
        onCleanup(() => disposed.push(value));
        return li;
      },
    );
  });

  return {
    created,
    dispose,
    disposed,
    nodeFor: (key) => root.querySelector(`[data-key="${key}"]`),
    order: () => [...root.querySelectorAll('li')].map((li) => li.textContent),
    root,
    setItems,
  };
}

interface ChildListChanges {
  readonly added: Node[];
  readonly removed: Node[];
}

// Records what an update does to `parent`'s children. A move — through native
// moveBefore() or the insertBefore() fallback — is recorded as a removal plus
// an insertion, so `added` holds every node that was inserted or moved.
function childListChanges(parent: Node, update: () => void): ChildListChanges {
  const observer = new MutationObserver(() => {});
  observer.observe(parent, { childList: true });

  try {
    update();
    const records = observer.takeRecords();

    return {
      added: records.flatMap((record) => [...record.addedNodes]),
      removed: records.flatMap((record) => [...record.removedNodes]),
    };
  } finally {
    observer.disconnect();
  }
}

function keysOf(nodes: readonly Node[]): (string | undefined)[] {
  return nodes.map((node) => (node as HTMLElement).dataset.key);
}

// O(n²) oracle, deliberately independent of the patience sort under test.
function longestIncreasingLength(values: readonly number[]): number {
  const lengths = values.map(() => 1);

  for (let index = 1; index < values.length; index += 1) {
    for (let before = 0; before < index; before += 1) {
      if ((values[before] as number) < (values[index] as number)) {
        lengths[index] = Math.max(
          lengths[index] as number,
          (lengths[before] as number) + 1,
        );
      }
    }
  }

  return Math.max(0, ...lengths);
}

describe('each() moves only rows whose relative order changed', () => {
  test('removing the first and last rows moves no retained row', () => {
    const list = setupList(['a', 'b', 'c', 'd', 'e', 'f']);

    const changes = childListChanges(list.root, () =>
      list.setItems(['b', 'c', 'd', 'e']),
    );

    expect(keysOf(changes.added)).toEqual([]);
    expect(keysOf(changes.removed)).toEqual(['a', 'f']);
    expect(list.order()).toEqual(['b', 'c', 'd', 'e']);
  });

  test('moving the last row to the front moves only that row', () => {
    const list = setupList(['a', 'b', 'c', 'd', 'e']);

    const changes = childListChanges(list.root, () =>
      list.setItems(['e', 'a', 'b', 'c', 'd']),
    );

    expect(keysOf(changes.added)).toEqual(['e']);
    expect(keysOf(changes.removed)).toEqual(['e']);
    expect(list.order()).toEqual(['e', 'a', 'b', 'c', 'd']);
  });

  test('swapping two distant rows moves exactly those two', () => {
    const list = setupList(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    const swapped = ['a', 'g', 'c', 'd', 'e', 'f', 'b', 'h'];

    const changes = childListChanges(list.root, () => list.setItems(swapped));

    expect(keysOf(changes.added).sort()).toEqual(['b', 'g']);
    expect(list.order()).toEqual(swapped);
  });

  test('new rows are inserted once, straight into place, among unmoved rows', () => {
    const list = setupList(['a', 'b', 'c', 'd', 'e']);

    const changes = childListChanges(list.root, () =>
      list.setItems(['b', 'x', 'c', 'y', 'd']),
    );

    expect(keysOf(changes.added)).toEqual(['x', 'y']);
    expect(keysOf(changes.removed)).toEqual(['a', 'e']);
    expect(list.order()).toEqual(['b', 'x', 'c', 'y', 'd']);
    expect(list.created).toEqual(['a', 'b', 'c', 'd', 'e', 'x', 'y']);
  });

  test('reversing moves every row but one', () => {
    const list = setupList(['a', 'b', 'c', 'd']);

    const changes = childListChanges(list.root, () =>
      list.setItems(['d', 'c', 'b', 'a']),
    );

    expect(changes.added).toHaveLength(3);
    expect(changes.removed).toHaveLength(3);
    expect(list.order()).toEqual(['d', 'c', 'b', 'a']);
  });

  test('a multi-node row moves all of its nodes, and only when reordered', () => {
    const root = el('div');
    const [items, setItems] = signal<readonly string[]>(['a', 'b', 'c']);

    enhance(root, () => {
      each(
        root,
        items,
        (item) => item,
        (item) => {
          const fragment = document.createDocumentFragment();
          fragment.append(el('span', `${item()}1`), el('span', `${item()}2`));
          return fragment;
        },
      );
    });

    const changes = childListChanges(root, () => setItems(['c', 'a', 'b']));

    expect(changes.added.map((node) => node.textContent)).toEqual(['c1', 'c2']);
    expect(
      [...root.querySelectorAll('span')].map((span) => span.textContent),
    ).toEqual(['c1', 'c2', 'a1', 'a2', 'b1', 'b2']);
  });

  test('a row that renders nothing never forces a visible row to move', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['ghost', 'a', 'b']);

    enhance(root, () => {
      each(
        root,
        items,
        (item) => item,
        (item) => {
          if (item() === 'ghost') {
            return null;
          }

          const li = el('li', item());
          li.dataset.key = item();
          return li;
        },
      );
    });

    // Only the node-less row changed place, so no visible row has to move.
    const changes = childListChanges(root, () => setItems(['a', 'ghost', 'b']));

    expect(changes.added).toEqual([]);
    expect([...root.children].map((li) => li.textContent)).toEqual(['a', 'b']);
  });

  test('a render failure during a reorder leaves committed rows in their old order', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['a', 'b', 'c']);

    const stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        if (item() === 'bad') {
          throw new Error('row render failed');
        }

        return el('li', item());
      },
    );

    // `c` has to move, but `bad` renders before any row does.
    expect(() => setItems(['c', 'bad', 'a', 'b'])).toThrow('row render failed');
    expect([...root.children].map((li) => li.textContent)).toEqual([
      'a',
      'b',
      'c',
    ]);

    stop();
  });

  test('a reordered row detached by external code is reinserted, never used as an anchor', () => {
    const list = setupList(['a', 'b', 'c', 'd']);
    const detached = list.nodeFor('b');

    detached?.remove();

    // Still attached, `b` would stay put on the longest in-order run and
    // anchor the new row `x`; detached, it has to move instead.
    expect(() => list.setItems(['c', 'a', 'x', 'b', 'd'])).not.toThrow();
    expect(list.order()).toEqual(['c', 'a', 'x', 'b', 'd']);
    expect(list.nodeFor('b')).toBe(detached);
  });

  test('a detached trailing row is reinserted rather than used as an insertion anchor', () => {
    const simple = setupList(['a', 'b']);
    const detachedB = simple.nodeFor('b');

    detachedB?.remove();

    expect(() => simple.setItems(['a', 'x', 'b'])).not.toThrow();
    expect(simple.order()).toEqual(['a', 'x', 'b']);
    expect(simple.nodeFor('b')).toBe(detachedB);

    const mixed = setupList(['a', 'b', 'c', 'd']);
    const detachedD = mixed.nodeFor('d');

    detachedD?.remove();

    expect(() => mixed.setItems(['c', 'b', 'x', 'd'])).not.toThrow();
    expect(mixed.order()).toEqual(['c', 'b', 'x', 'd']);
    expect(mixed.nodeFor('d')).toBe(detachedD);

    // Subsequent updates keep working normally.
    mixed.setItems(['d', 'x']);
    expect(mixed.order()).toEqual(['d', 'x']);
  });

  test('a detached leading row is reinserted on the next update', () => {
    const reordered = setupList(['a', 'b', 'c']);
    const detachedA = reordered.nodeFor('a');

    detachedA?.remove();

    expect(() => reordered.setItems(['a', 'c', 'b'])).not.toThrow();
    expect(reordered.order()).toEqual(['a', 'c', 'b']);
    expect(reordered.nodeFor('a')).toBe(detachedA);

    const appended = setupList(['a', 'b']);
    const detachedFirst = appended.nodeFor('a');

    detachedFirst?.remove();

    expect(() => appended.setItems(['a', 'b', 'c'])).not.toThrow();
    expect(appended.order()).toEqual(['a', 'b', 'c']);
    expect(appended.nodeFor('a')).toBe(detachedFirst);
  });

  test('seeded updates move exactly the rows a minimal reorder must move', () => {
    const keyPool = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const list = setupList(['a', 'b', 'c', 'd', 'e']);
    let randomState = 0xc0ffee;

    const nextRandom = (limit: number): number => {
      randomState = (Math.imul(randomState, 1_664_525) + 1_013_904_223) >>> 0;
      return randomState % limit;
    };

    for (let step = 0; step < 80; step += 1) {
      const shuffled = [...keyPool];

      for (let index = shuffled.length - 1; index > 0; index -= 1) {
        const other = nextRandom(index + 1);
        const held = shuffled[index] as string;
        shuffled[index] = shuffled[other] as string;
        shuffled[other] = held;
      }

      const next = shuffled.slice(0, nextRandom(keyPool.length + 1));
      const previous = list.order() as string[];
      const kept = next.filter((key) => previous.includes(key));
      const minimalMoves =
        kept.length -
        longestIncreasingLength(kept.map((key) => previous.indexOf(key)));

      const changes = childListChanges(list.root, () => list.setItems(next));
      const added = keysOf(changes.added) as string[];
      const moved = added.filter((key) => previous.includes(key));

      expect(list.order()).toEqual(next);
      expect(moved).toHaveLength(minimalMoves);
      // Every new row is inserted exactly once and never moved afterwards.
      expect(added.filter((key) => !previous.includes(key)).sort()).toEqual(
        next.filter((key) => !previous.includes(key)).sort(),
      );
      expect((keysOf(changes.removed) as string[]).sort()).toEqual(
        [...previous.filter((key) => !next.includes(key)), ...moved].sort(),
      );
    }
  });

  test('an untouched row keeps focus without native moveBefore()', () => {
    // WebKit has no moveBefore(), and its insertBefore() fallback drops focus
    // from any row it moves. Shadowing the method on this parent puts every
    // engine on that path, so focus survives only if the row is not moved.
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);

    Object.defineProperty(root, 'moveBefore', {
      configurable: true,
      value: undefined,
    });
    document.body.append(root);

    try {
      enhance(root, () => {
        each(
          root,
          items,
          (item) => item,
          (item) => {
            const li = el('li');
            const input = document.createElement('input');
            input.dataset.key = item();
            li.append(input);
            return li;
          },
        );
      });

      const focused = root.querySelector<HTMLInputElement>('[data-key="c"]');
      focused?.focus();
      expect(document.activeElement).toBe(focused);

      // Removing the first and last rows leaves every other row in place.
      setItems(['b', 'c', 'd']);
      expect(document.activeElement).toBe(focused);

      // Moving another row to the front moves that row alone.
      setItems(['d', 'b', 'c']);
      expect(document.activeElement).toBe(focused);
      expect(
        [...root.querySelectorAll('input')].map((input) => input.dataset.key),
      ).toEqual(['d', 'b', 'c']);
    } finally {
      root.remove();
    }
  });

  test('a moved custom element keeps the scope it created as it reconnected', () => {
    // Moving a row disconnects and reconnects its custom elements, unless the
    // engine has moveBefore() and the element defines connectedMoveCallback.
    // The scope the element creates as it reconnects is its own: the list's
    // controlling effect, which disposes what it owns on its next run, must
    // not take it over.
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['a', 'b', 'c']);
    const [count, setCount] = signal(0);

    document.body.append(root);

    try {
      enhance(root, () => {
        each(
          root,
          items,
          (item) => item,
          () => {
            const node = document.createElement('regions-scoped');
            (node as ScopedElement).source = count;
            return node;
          },
        );
      });

      setItems(['c', 'b', 'a']); // moves two rows
      setItems(['c', 'b', 'a', 'd']); // runs the controlling effect again
      setCount(1);

      expect([...root.children].map((row) => row.textContent)).toEqual([
        '1',
        '1',
        '1',
        '1',
      ]);
    } finally {
      root.remove();
    }
  });

  test("a scope a custom element starts as a region inserts it is the element's own", () => {
    // Inserting runs the element's connectedCallback outside the branch's
    // scope, so the scope it starts ends in its own disconnectedCallback,
    // after it has left the page, just as for a row that each() moved.
    const root = el('main');
    const [open, setOpen] = signal(true);
    const connectedAtEnd: boolean[] = [];

    class TrackedEnd extends HTMLElement {
      stop: (() => void) | undefined;

      connectedCallback(): void {
        this.stop = enhance(this, () => {
          onCleanup(() => {
            connectedAtEnd.push(this.isConnected);
          });
        });
      }

      disconnectedCallback(): void {
        this.stop?.();
      }
    }

    customElements.define('regions-tracked-end', TrackedEnd);
    document.body.append(root);

    try {
      when(root, open, () => document.createElement('regions-tracked-end'));
      setOpen(false);
      expect(connectedAtEnd).toEqual([false]);
    } finally {
      root.remove();
    }
  });
});

describe('each', () => {
  test('renders items in order', () => {
    const list = setupList(['a', 'b', 'c']);

    expect(list.order()).toEqual(['a', 'b', 'c']);
  });

  test('append reuses existing nodes and creates only the new row', () => {
    const list = setupList(['a', 'b']);
    const aNode = list.nodeFor('a');

    list.setItems(['a', 'b', 'c']);

    expect(list.order()).toEqual(['a', 'b', 'c']);
    expect(list.nodeFor('a')).toBe(aNode);
    expect(list.created).toEqual(['a', 'b', 'c']);
  });

  test('prepend reuses existing nodes', () => {
    const list = setupList(['b', 'c']);

    list.setItems(['a', 'b', 'c']);

    expect(list.order()).toEqual(['a', 'b', 'c']);
    expect(list.created).toEqual(['b', 'c', 'a']);
  });

  test('removing an item disposes only that row', () => {
    const list = setupList(['a', 'b', 'c']);

    list.setItems(['a', 'c']);

    expect(list.order()).toEqual(['a', 'c']);
    expect(list.disposed).toEqual(['b']);
  });

  test('removes a row that is a form whose controls are named remove and parentNode', () => {
    // Each control shadows the form's own property of that name.
    const root = el('main');
    const header = el('header');
    const [items, setItems] = signal(['a', 'b']);

    root.append(header);

    const stop = enhance(root, () => {
      each(
        root,
        items,
        (item) => item,
        (item) => {
          const form = el('form');
          const removeControl = el('button', item());
          const parentControl = el('input');

          removeControl.setAttribute('name', 'remove');
          parentControl.setAttribute('name', 'parentNode');
          form.append(removeControl, parentControl);
          return form;
        },
      );
    });

    setItems(['b']);
    expect(
      [...root.querySelectorAll('form')].map((form) => form.textContent),
    ).toEqual(['b']);

    stop();
    expect([...root.childNodes].map((node) => node.nodeName)).toEqual([
      'HEADER',
    ]);
  });

  test('removes a row inside a form whose control is named removeChild', () => {
    // The control shadows the parent form's own removeChild() method.
    const form = el('form');
    const control = el('input');
    const [items, setItems] = signal(['a', 'b']);

    control.setAttribute('name', 'removeChild');
    form.append(control);

    const stop = enhance(form, () => {
      each(
        form,
        items,
        (item) => item,
        (item) => el('p', item()),
      );
    });

    setItems(['b']);
    expect(
      [...form.querySelectorAll('p')].map((row) => row.textContent),
    ).toEqual(['b']);

    stop();
    expect([...form.childNodes].map((node) => node.nodeName)).toEqual([
      'INPUT',
    ]);
  });

  test('reverse reorders without re-creating rows', () => {
    const list = setupList(['a', 'b', 'c']);
    const nodes = new Map(
      (['a', 'b', 'c'] as const).map((key) => [key, list.nodeFor(key)]),
    );

    list.setItems(['c', 'b', 'a']);

    expect(list.order()).toEqual(['c', 'b', 'a']);
    expect(list.created).toEqual(['a', 'b', 'c']);

    for (const [key, node] of nodes) {
      expect(list.nodeFor(key)).toBe(node);
    }
  });

  test('reorder recovers when external DOM code detaches a row node', () => {
    const list = setupList(['a', 'b', 'c']);
    const detached = list.nodeFor('b');

    detached?.remove();

    expect(() => list.setItems(['c', 'b', 'a'])).not.toThrow();
    expect(list.order()).toEqual(['c', 'b', 'a']);
    expect(list.nodeFor('b')).toBe(detached);
    expect(list.created).toEqual(['a', 'b', 'c']);

    // The failed native atomic move must not stop the controlling effect.
    list.setItems(['b', 'a']);
    expect(list.order()).toEqual(['b', 'a']);
  });

  test('reorder preserves focus when native state-preserving moves exist', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['a', 'b', 'c']);

    document.body.append(root);

    try {
      enhance(root, () => {
        each(
          root,
          items,
          (item) => item,
          (item) => {
            const li = el('li');
            const input = document.createElement('input');
            input.dataset.key = item();
            li.append(input);
            return li;
          },
        );
      });

      const focused = root.querySelector<HTMLInputElement>('[data-key="b"]');
      focused?.focus();
      expect(document.activeElement).toBe(focused);

      setItems(['c', 'b', 'a']);

      expect(
        [...root.querySelectorAll('input')].map((input) => input.dataset.key),
      ).toEqual(['c', 'b', 'a']);

      // Safari/WebKit currently takes the insertBefore ordering fallback.
      if (typeof root.moveBefore === 'function') {
        expect(document.activeElement).toBe(focused);
      }
    } finally {
      root.remove();
    }
  });

  test('arbitrary reorder produces the correct order', () => {
    const list = setupList(['a', 'b', 'c', 'd', 'e']);

    list.setItems(['c', 'a', 'e', 'b', 'd']);

    expect(list.order()).toEqual(['c', 'a', 'e', 'b', 'd']);
    expect(list.created).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  test('seeded reconciliation sequences preserve row model invariants', () => {
    interface ModelItem {
      readonly key: string;
      readonly label: string;
    }

    interface ObservedRow {
      cleanupCount: number;
      readonly index: () => number;
      readonly item: () => ModelItem;
      readonly key: string;
      node: HTMLElement | null;
    }

    const root = el('ul');
    const keyPool = ['a', 'b', 'empty-a', 'c', 'd', 'empty-b', 'e', 'f'];
    const emptyKeys = new Set(['empty-a', 'empty-b']);
    let randomState = 0x5eed1234;
    let step = 0;

    const nextRandom = (limit: number): number => {
      randomState = (Math.imul(randomState, 1_664_525) + 1_013_904_223) >>> 0;
      return randomState % limit;
    };
    const makeItems = (keys: readonly string[]): readonly ModelItem[] =>
      keys.map((key) => ({ key, label: `${key}@${step}` }));

    const [items, setItems] = signal<readonly ModelItem[]>(
      makeItems(['a', 'empty-a', 'b', 'c']),
    );
    const activeRows = new Map<string, ObservedRow>();
    const observedRows: ObservedRow[] = [];

    const stop = each(
      root,
      items,
      (item) => item.key,
      (item, index, key) => {
        const row: ObservedRow = {
          cleanupCount: 0,
          index,
          item,
          key,
          node: null,
        };
        activeRows.set(key, row);
        observedRows.push(row);

        onCleanup(() => {
          row.cleanupCount += 1;

          if (activeRows.get(key) === row) {
            activeRows.delete(key);
          }
        });

        if (emptyKeys.has(key)) {
          return null;
        }

        row.node = el('li');
        row.node.dataset.rowKey = key;
        text(row.node, () => `${item().label}:${index()}`);
        return row.node;
      },
    );

    const assertModel = (expected: readonly ModelItem[]): void => {
      const expectedDom: HTMLElement[] = [];

      expected.forEach((modelItem, index) => {
        const row = activeRows.get(modelItem.key);
        expect(row).toBeDefined();
        expect(row?.item()).toBe(modelItem);
        expect(row?.index()).toBe(index);

        if (row?.node) {
          expect(row.node.textContent).toBe(`${modelItem.label}:${index}`);
          expectedDom.push(row.node);
        }
      });

      const actualDom = [...root.children];
      expect(actualDom).toHaveLength(expectedDom.length);

      expectedDom.forEach((node, index) => {
        expect(actualDom[index]).toBe(node);
      });

      expect(
        [...root.querySelectorAll<HTMLElement>('[data-row-key]')].map(
          (node) => node.dataset.rowKey,
        ),
      ).toEqual(
        expected
          .filter((item) => !emptyKeys.has(item.key))
          .map((item) => item.key),
      );
    };

    let model = items();
    assertModel(model);

    for (step = 1; step <= 72; step += 1) {
      const shuffledKeys = [...keyPool];

      for (let index = shuffledKeys.length - 1; index > 0; index -= 1) {
        const other = nextRandom(index + 1);
        const held = shuffledKeys[index] as string;
        shuffledKeys[index] = shuffledKeys[other] as string;
        shuffledKeys[other] = held;
      }

      const nextModel = makeItems(
        shuffledKeys.slice(0, nextRandom(keyPool.length + 1)),
      );
      const previousRows = new Map(activeRows);
      const previousNodes = new Map(
        [...previousRows].map(([key, row]) => [key, row.node]),
      );

      setItems(nextModel);

      const nextKeys = new Set(nextModel.map((item) => item.key));

      for (const [key, row] of previousRows) {
        if (nextKeys.has(key)) {
          expect(activeRows.get(key)).toBe(row);
          expect(row.node).toBe(previousNodes.get(key));
          expect(row.cleanupCount).toBe(0);
        } else {
          expect(row.cleanupCount).toBe(1);
        }
      }

      for (const row of observedRows) {
        expect(row.cleanupCount).toBe(activeRows.get(row.key) === row ? 0 : 1);
      }

      model = nextModel;
      assertModel(model);
    }

    expect(
      observedRows.filter((row) => row.key === 'empty-a').length,
    ).toBeGreaterThan(1);
    expect(observedRows.length).toBeGreaterThan(keyPool.length);

    stop();

    expect(root.childNodes).toHaveLength(0);
    expect(activeRows.size).toBe(0);

    for (const row of observedRows) {
      expect(row.cleanupCount).toBe(1);
    }
  });

  test('replacing all items disposes old rows and creates new ones', () => {
    const list = setupList(['a', 'b']);

    list.setItems(['x', 'y', 'z']);

    expect(list.order()).toEqual(['x', 'y', 'z']);
    expect([...list.disposed].sort()).toEqual(['a', 'b']);
    expect(list.created).toEqual(['a', 'b', 'x', 'y', 'z']);
  });

  test('clearing the list disposes every row and keeps the region live', () => {
    const list = setupList(['a', 'b', 'c']);

    list.setItems([]);

    expect(list.order()).toEqual([]);
    expect([...list.disposed].sort()).toEqual(['a', 'b', 'c']);

    // An emptied region still reconciles: new rows render in its place.
    list.setItems(['x', 'y']);

    expect(list.order()).toEqual(['x', 'y']);
    expect(list.created).toEqual(['a', 'b', 'c', 'x', 'y']);
  });

  test('per-item reactive bindings update and stop after removal', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly { id: number }[]>([{ id: 1 }]);
    const [tick, setTick] = signal(0);

    enhance(root, () => {
      each(
        root,
        items,
        (item) => item.id,
        (item) => {
          const li = el('li');
          text(li, () => `${item().id}:${tick()}`);
          return li;
        },
      );
    });

    expect(root.querySelector('li')?.textContent).toBe('1:0');

    setTick(1);
    expect(root.querySelector('li')?.textContent).toBe('1:1');
    const row = root.querySelector('li');

    setItems([]);
    setTick(2);
    expect(row?.textContent).toBe('1:1');
    expect(root.querySelector('li')).toBeNull();
  });

  test('multi-node fragment rows move as a unit', () => {
    const root = el('div');
    const [items, setItems] = signal<readonly string[]>(['a', 'b']);

    enhance(root, () => {
      each(
        root,
        items,
        (item) => item,
        (item) => {
          const value = item();
          const fragment = document.createDocumentFragment();
          fragment.append(el('span', `${value}1`), el('span', `${value}2`));
          return fragment;
        },
      );
    });

    expect(
      [...root.querySelectorAll('span')].map((s) => s.textContent),
    ).toEqual(['a1', 'a2', 'b1', 'b2']);

    setItems(['b', 'a']);
    expect(
      [...root.querySelectorAll('span')].map((s) => s.textContent),
    ).toEqual(['b1', 'b2', 'a1', 'a2']);
  });

  test('rows whose render returns an array with a fragment move as a unit', () => {
    const root = el('div');
    const [items, setItems] = signal<readonly string[]>(['a', 'b']);

    enhance(root, () => {
      each(
        root,
        items,
        (item) => item,
        (item) => {
          const value = item();
          const fragment = document.createDocumentFragment();
          fragment.append(el('span', `${value}1`), el('span', `${value}2`));
          return [fragment, el('span', `${value}3`)];
        },
      );
    });

    expect(
      [...root.querySelectorAll('span')].map((s) => s.textContent),
    ).toEqual(['a1', 'a2', 'a3', 'b1', 'b2', 'b3']);

    setItems(['b', 'a']);
    expect(
      [...root.querySelectorAll('span')].map((s) => s.textContent),
    ).toEqual(['b1', 'b2', 'b3', 'a1', 'a2', 'a3']);

    setItems(['a']);
    expect(
      [...root.querySelectorAll('span')].map((s) => s.textContent),
    ).toEqual(['a1', 'a2', 'a3']);
  });

  test('inserts the list before options.before and grows in place', () => {
    const root = el('div');
    const footer = el('footer', 'footer');
    const [items, setItems] = signal<readonly string[]>(['a', 'b']);

    root.append(footer);

    enhance(root, () => {
      each(
        root,
        items,
        (item) => item,
        (item) => el('span', item()),
        { before: footer },
      );
    });

    expect([...root.children].map((child) => child.textContent)).toEqual([
      'a',
      'b',
      'footer',
    ]);

    setItems(['a', 'b', 'c']);
    expect([...root.children].map((child) => child.textContent)).toEqual([
      'a',
      'b',
      'c',
      'footer',
    ]);
  });

  test('returned cleanup tears down the list and the anchors', () => {
    const root = el('ul');
    const [items] = signal<readonly string[]>(['a', 'b']);

    const stop = each(
      root,
      items,
      (item) => item,
      (item) => el('li', item()),
    );

    expect(root.querySelectorAll('li').length).toBe(2);

    stop();
    expect(root.querySelectorAll('li').length).toBe(0);
    expect(root.childNodes.length).toBe(0);
  });

  test('disposing the enclosing scope tears down the list', () => {
    const list = setupList(['a', 'b']);

    expect(list.root.querySelectorAll('li').length).toBe(2);

    list.dispose();
    expect([...list.disposed].sort()).toEqual(['a', 'b']);
    expect(list.root.querySelectorAll('li').length).toBe(0);
    expect(list.root.childNodes.length).toBe(0);
  });

  test('rejects duplicate keys before initial rendering', () => {
    const root = el('ul');
    let renders = 0;

    expect(() => {
      each(
        root,
        ['a', 'a'],
        (item) => item,
        (item) => {
          renders += 1;
          return el('li', item());
        },
      );
    }).toThrow('each() keys must be unique; duplicate key at index 1.');

    expect(renders).toBe(0);
    expect(root.childNodes).toHaveLength(0);
  });

  test('rejects duplicate-key updates without orphaning committed rows', () => {
    const list = setupList(['a', 'b']);

    expect(() => list.setItems(['a', 'a'])).toThrow(
      'each() keys must be unique; duplicate key at index 1.',
    );

    expect(list.order()).toEqual(['a', 'b']);
    expect(list.created).toEqual(['a', 'b']);
    expect(list.disposed).toEqual([]);

    // A failed reactive update disposes its controlling effect, but the
    // returned cleanup must still own every previously committed row.
    list.setItems(['b', 'a']);
    expect(list.order()).toEqual(['a', 'b']);

    list.dispose();
    expect([...list.disposed].sort()).toEqual(['a', 'b']);
    expect(list.root.childNodes).toHaveLength(0);
  });

  test('keys every index of a sparse array, holes included', () => {
    const root = el('ul');
    const placeholders: (string | undefined)[] = Array(2);
    const [items, setItems] =
      signal<readonly (string | undefined)[]>(placeholders);
    const keys: number[] = [];

    enhance(root, () => {
      each(
        root,
        items,
        (_item, index) => index,
        (item, _index, key) => {
          keys.push(key);
          const li = el('li');
          text(li, () => item() ?? 'loading');
          return li;
        },
      );
    });

    expect(keys).toEqual([0, 1]);
    expect([...root.children].map((li) => li.textContent)).toEqual([
      'loading',
      'loading',
    ]);

    // A later sparse list keys its holes the same way.
    const loaded: (string | undefined)[] = Array(3);
    loaded[0] = 'a';
    loaded[2] = 'c';
    setItems(loaded);

    expect(keys).toEqual([0, 1, 2]);
    expect([...root.children].map((li) => li.textContent)).toEqual([
      'a',
      'loading',
      'c',
    ]);
  });

  test('same-key replacement updates the item accessor without re-rendering', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly { id: number; label: string }[]>([
      { id: 1, label: 'first' },
    ]);
    let renders = 0;

    enhance(root, () => {
      each(
        root,
        items,
        (item) => item.id,
        (item) => {
          renders += 1;
          const li = el('li');
          text(li, () => item().label);
          return li;
        },
      );
    });

    expect(root.querySelector('li')?.textContent).toBe('first');
    expect(renders).toBe(1);

    // Same key, new object: the row and DOM are reused while its live item
    // accessor publishes the replacement.
    setItems([{ id: 1, label: 'second' }]);
    expect(renders).toBe(1);
    expect(root.querySelector('li')?.textContent).toBe('second');
  });

  test("render's item and index accessors track reorders", () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['a', 'b', 'c']);

    enhance(root, () => {
      each(
        root,
        items,
        (item) => item,
        (item, index) => {
          const li = el('li');
          text(li, () => `${item()}@${index()}`);
          return li;
        },
      );
    });

    expect(
      [...root.querySelectorAll('li')].map((li) => li.textContent),
    ).toEqual(['a@0', 'b@1', 'c@2']);

    // Reversing reuses every row by key while publishing its current position.
    setItems(['c', 'b', 'a']);

    expect(
      [...root.querySelectorAll('li')].map((li) => li.textContent),
    ).toEqual(['c@0', 'b@1', 'a@2']);
  });

  test('prepending updates reused row indices and initializes the new row', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['a', 'b', 'c']);

    enhance(root, () => {
      each(
        root,
        items,
        (item) => item,
        (item, index) => {
          const li = el('li');
          text(li, () => `${item()}@${index()}`);
          return li;
        },
      );
    });

    // Prepend a new key: a/b/c keep their DOM and receive their new indices.
    setItems(['x', 'a', 'b', 'c']);

    expect(
      [...root.querySelectorAll('li')].map((li) => li.textContent),
    ).toEqual(['x@0', 'a@1', 'b@2', 'c@3']);
  });

  test('reconciles rows that render no nodes without disturbing visible order', () => {
    const root = el('ul');

    // "ghost" items render nothing; the rest render an <li>. Reordering with
    // node-less rows interleaved exercises the placement pass that carries the
    // insertion reference across empty rows.
    const [items, setItems] = signal<readonly string[]>([
      'a',
      'ghost1',
      'b',
      'ghost2',
      'c',
    ]);

    enhance(root, () => {
      each(
        root,
        items,
        (item) => item,
        (item) => (item().startsWith('ghost') ? null : el('li', item())),
      );
    });

    const visible = (): (string | null)[] =>
      [...root.querySelectorAll('li')].map((li) => li.textContent);

    expect(visible()).toEqual(['a', 'b', 'c']);

    setItems(['c', 'ghost2', 'b', 'ghost1', 'a']);
    expect(visible()).toEqual(['c', 'b', 'a']);

    setItems(['ghost1', 'b', 'ghost2', 'a']);
    expect(visible()).toEqual(['b', 'a']);
  });

  test('rows inserted before a row that renders nothing land before the next visible row', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['ghost', 'b']);

    enhance(root, () => {
      each(
        root,
        items,
        (item) => item,
        (item) => (item().startsWith('ghost') ? null : el('li', item())),
      );
    });

    // The new row's insertion reference comes from the synced tail, whose
    // first row renders no nodes: it must be looked up past that empty row
    // rather than falling back to the end anchor.
    setItems(['x', 'ghost', 'b']);

    expect(
      [...root.querySelectorAll('li')].map((li) => li.textContent),
    ).toEqual(['x', 'b']);
  });

  test('a declared row builder that returns nothing reconciles cleanly', () => {
    // The `each()` half of the declared-builder regression: the row builder
    // above returns an explicit `null`, which always type-checked. A declared
    // builder with no `return` infers `void` and did not.
    function renderNothing() {}

    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['a', 'b']);

    const stop = each(root, items, (item) => item, renderNothing);

    // Two anchors, no rows — before and after a keyed update.
    expect(root.childNodes.length).toBe(2);

    setItems(['b', 'c', 'a']);
    expect(root.childNodes.length).toBe(2);

    stop();
    expect(root.childNodes.length).toBe(0);
  });

  test('an async row builder behind a () => void annotation is rejected', () => {
    // The `each()` half of the async-behind-void guard; see the `when()` tests.
    const builder: () => void = async () => {
      throw new Error('row failed');
    };

    const root = el('ul');
    const [items] = signal<readonly number[]>([1, 2]);

    expect(() => each(root, items, (item) => item, builder)).toThrow(
      /must be synchronous and must not return a PromiseLike value/,
    );

    expect(root.childNodes.length).toBe(0);
  });

  test('list accessor may dispose its own each() region', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>([]);
    let renders = 0;
    let stop = (): void => undefined;

    stop = each(
      root,
      () => {
        const current = items();

        if (current.length > 0) {
          stop();
        }

        return current;
      },
      (item) => item,
      (item) => {
        renders += 1;
        return el('li', item());
      },
    );

    expect(() => setItems(['a'])).not.toThrow();
    expect(renders).toBe(0);
    expect(root.childNodes).toHaveLength(0);

    setItems(['b']);
    expect(renders).toBe(0);
  });

  test('key callback may dispose its own each() region', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>([]);
    let renders = 0;
    let stop = (): void => undefined;

    stop = each(
      root,
      items,
      (item) => {
        stop();
        return item;
      },
      (item) => {
        renders += 1;
        return el('li', item());
      },
    );

    expect(() => setItems(['a'])).not.toThrow();
    expect(renders).toBe(0);
    expect(root.childNodes).toHaveLength(0);

    setItems(['b']);
    expect(renders).toBe(0);
  });

  test('render callback may dispose its region and rolls back earlier rows', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>([]);
    const rendered: string[] = [];
    const cleaned: string[] = [];
    let stop = (): void => undefined;

    stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        const value = item();
        rendered.push(value);
        onCleanup(() => {
          cleaned.push(value);
        });

        if (value === 'stop') {
          stop();
        }

        return el('li', value);
      },
    );

    expect(() => setItems(['a', 'stop', 'later'])).not.toThrow();
    expect(rendered).toEqual(['a', 'stop']);
    expect([...cleaned].sort()).toEqual(['a', 'stop']);
    expect(root.childNodes).toHaveLength(0);

    setItems(['after']);
    expect(rendered).toEqual(['a', 'stop']);
  });

  test('row cleanup does not register nested cleanup on the list effect', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['1']);
    const marks: string[] = [];

    const stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        const value = item();
        onCleanup(() => {
          marks.push(`row-${value}-cleanup`);
          onCleanup(() => {
            marks.push(`stray-from-row-${value}`);
          });
        });
        return el('li', value);
      },
    );

    setItems(['2']);
    expect(marks).toEqual(['row-1-cleanup']);

    setItems(['3']);
    expect(marks).toEqual(['row-1-cleanup', 'row-2-cleanup']);

    stop();
    expect(marks).toEqual(['row-1-cleanup', 'row-2-cleanup', 'row-3-cleanup']);
  });

  test('row cleanup may dispose the region without leaking replacement rows', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['old']);
    const rendered: string[] = [];
    const cleaned: string[] = [];
    let stop = (): void => undefined;

    stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        const value = item();
        rendered.push(value);
        onCleanup(() => {
          cleaned.push(value);

          if (value === 'old') {
            stop();
          }
        });
        return el('li', value);
      },
    );

    expect(() => setItems(['new'])).not.toThrow();
    expect(rendered).toEqual(['old', 'new']);
    expect([...cleaned].sort()).toEqual(['new', 'old']);
    expect(root.childNodes).toHaveLength(0);

    setItems(['later']);
    expect(rendered).toEqual(['old', 'new']);
  });

  test('a custom element callback run by inserting a row may dispose its own each() region', () => {
    // The connectedCallback runs between the insertions of a row's two nodes,
    // so the second insertion would target an anchor the disposal removed.
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['a']);
    let stop = (): void => undefined;

    document.body.append(root);

    try {
      stop = each(
        root,
        items,
        (item) => item,
        (item) => [lifecycleElement(item()), el('li', item())],
      );
      onLifecycle = (node) => {
        if (node.id === 'b') {
          onLifecycle = undefined;
          stop();
        }
      };

      expect(() => setItems(['a', 'b'])).not.toThrow();
      expect(root.childNodes).toHaveLength(0);
    } finally {
      root.remove();
    }
  });

  test('a custom element callback run by moving a row may dispose its own each() region', () => {
    // Moving a row runs its custom elements' callbacks inside the move, so the
    // rows still waiting to move may already be gone.
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
    let stop = (): void => undefined;

    document.body.append(root);

    try {
      stop = each(
        root,
        items,
        (item) => item,
        (item) => lifecycleElement(item()),
      );
      onLifecycle = (node) => {
        if (node.id === 'a') {
          onLifecycle = undefined;
          stop();
        }
      };

      // Swapping the ends moves both rows, 'a' first.
      expect(() => setItems(['e', 'b', 'c', 'd', 'a'])).not.toThrow();
      expect(root.childNodes).toHaveLength(0);
    } finally {
      root.remove();
    }
  });

  test('render self-disposal surfaces cleanup errors from earlier row rollback', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>([]);
    const cleaned: string[] = [];
    let stop = (): void => undefined;

    stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        const value = item();
        onCleanup(() => {
          cleaned.push(value);

          if (value === 'a') {
            throw new Error('rollback a failed');
          }
        });

        if (value === 'stop') {
          stop();
        }

        return el('li', value);
      },
    );

    expect(() => setItems(['a', 'stop'])).toThrow('rollback a failed');
    expect([...cleaned].sort()).toEqual(['a', 'stop']);
    expect(root.childNodes).toHaveLength(0);
  });

  test('render self-disposal surfaces its current row cleanup error', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>([]);
    let cleanups = 0;
    let stop = (): void => undefined;

    stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        onCleanup(() => {
          cleanups += 1;
          throw new Error('current row rollback failed');
        });
        stop();
        return el('li', item());
      },
    );

    expect(() => setItems(['stop'])).toThrow('current row rollback failed');
    expect(cleanups).toBe(1);
    expect(root.childNodes).toHaveLength(0);
  });

  test('row-cleanup disposal surfaces replacement rollback errors', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['old']);
    const cleaned: string[] = [];
    let stop = (): void => undefined;

    stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        const value = item();
        onCleanup(() => {
          cleaned.push(value);

          if (value === 'old') {
            stop();
          }

          if (value === 'new') {
            throw new Error('replacement rollback failed');
          }
        });
        return el('li', value);
      },
    );

    expect(() => setItems(['new'])).toThrow('replacement rollback failed');
    expect([...cleaned].sort()).toEqual(['new', 'old']);
    expect(root.childNodes).toHaveLength(0);
  });
});

describe('region controllers run before the bindings they own', () => {
  // Every scenario first reruns the controlling effect through an input its
  // branch never reads. A rerun re-tracks the controller's sources, which
  // moves it behind the branch's own bindings in subscription order — the
  // order the flush used to follow.
  interface User {
    readonly name: string;
    readonly roles: readonly string[];
  }

  const ada: User = { name: 'Ada', roles: ['admin', 'author'] };

  // A guarded `when()` whose branch binding assumes the guard, as
  // `text(p, () => user()!.name)` does. Records every user the binding saw.
  function setupGuardedBranch() {
    const root = el('main');
    const [tab, setTab] = signal('profile');
    const [user, setUser] = signal<User | null>(ada);
    const observed: (User | null)[] = [];

    enhance(root, () => {
      when(
        root,
        () => tab() !== 'settings' && user() !== null,
        () => {
          const p = el('p');
          text(p, () => {
            const current = user();
            observed.push(current);
            return (current as User).name;
          });
          return p;
        },
        () => el('p', 'signed out'),
      );
    });

    return { observed, root, setTab, setUser };
  }

  test('a when() branch binding never runs against the state that removes it', () => {
    const branch = setupGuardedBranch();

    branch.setTab('billing');
    expect(() => branch.setUser(null)).not.toThrow();

    expect(branch.observed).toEqual([ada]);
    expect(branch.root.textContent).toBe('signed out');
  });

  test('a memo condition settles before the branch bindings run', () => {
    const [tab, setTab] = signal('profile');
    const [user, setUser] = signal<User | null>(ada);
    const visible = memo(() => tab() !== 'settings' && user() !== null);
    const root = el('main');
    const observed: (User | null)[] = [];

    enhance(root, () => {
      when(root, visible, () => {
        const p = el('p');
        text(p, () => {
          const current = user();
          observed.push(current);
          return (current as User).name;
        });
        return p;
      });
    });

    setTab('billing');
    expect(() => setUser(null)).not.toThrow();

    expect(observed).toEqual([ada]);
    expect(root.querySelector('p')).toBeNull();
  });

  test('a batch settles the controller before the branch bindings', () => {
    const branch = setupGuardedBranch();

    branch.setTab('billing');

    // Writing the guarded state first notifies the binding before the
    // controller.
    expect(() =>
      batch(() => {
        branch.setUser(null);
        branch.setTab('profile');
      }),
    ).not.toThrow();

    expect(branch.observed).toEqual([ada]);
    expect(branch.root.textContent).toBe('signed out');
  });

  test('state written mid-flush by a younger effect still settles the controller first', () => {
    const root = el('main');
    const [tab, setTab] = signal('profile');
    const [user, setUser] = signal<User | null>(ada);
    const [session, setSession] = signal(true);
    const observed: (User | null)[] = [];

    enhance(root, () => {
      when(
        root,
        () => tab() !== 'settings' && user() !== null,
        () => {
          const p = el('p');
          text(p, () => {
            const current = user();
            observed.push(current);
            return (current as User).name;
          });
          return p;
        },
      );

      // Created after the region, so it is younger than every binding in the
      // branch, and it writes the guarded state while the flush is running.
      effect(() => {
        if (!session()) {
          setUser(null);
        }
      });
    });

    setTab('billing');
    expect(() => setSession(false)).not.toThrow();

    expect(observed).toEqual([ada]);
    expect(root.querySelector('p')).toBeNull();
  });

  test('an outer branch is removed before the regions nested inside it update', () => {
    const root = el('main');
    const [tab, setTab] = signal('profile');
    const [user, setUser] = signal<User | null>(ada);
    const observed: (User | null)[] = [];
    const guardedUser = (): User => {
      const current = user();
      observed.push(current);
      return current as User;
    };

    enhance(root, () => {
      when(
        root,
        () => tab() !== 'settings' && user() !== null,
        () => {
          const list = el('ul');

          // The nested list and its rows both assume the outer guard.
          each(
            list,
            () => guardedUser().roles,
            (role) => role,
            (role) => {
              const li = el('li');
              text(li, () => `${guardedUser().name}: ${role()}`);
              return li;
            },
          );

          return list;
        },
      );
    });

    expect(root.textContent).toBe('Ada: adminAda: author');
    observed.length = 0;

    setTab('billing');
    expect(() => setUser(null)).not.toThrow();

    expect(observed).toEqual([]);
    expect(root.querySelector('ul')).toBeNull();
  });

  test('an each() row is removed before its bindings read the entry it was removed for', () => {
    const root = el('ul');
    const [entries, setEntries] = signal<
      Readonly<Record<string, { readonly title: string }>>
    >({ a: { title: 'one' }, b: { title: 'two' } });
    const [query, setQuery] = signal('');
    const observed: (string | undefined)[] = [];

    enhance(root, () => {
      each(
        root,
        () =>
          Object.keys(entries()).filter((id) =>
            entries()[id]?.title.includes(query()),
          ),
        (id) => id,
        (id) => {
          const li = el('li');
          text(li, () => {
            const entry = entries()[id()];
            observed.push(entry?.title);
            return (entry as { readonly title: string }).title;
          });
          return li;
        },
      );
    });

    observed.length = 0;

    // Both titles still match, so only the list effect reruns.
    setQuery('o');
    expect(() => setEntries({ a: { title: 'one' } })).not.toThrow();

    expect(observed).toEqual(['one']);
    expect([...root.children].map((li) => li.textContent)).toEqual(['one']);
  });

  test('retained each() rows read their updated index, never the stale one', () => {
    const root = el('ul');
    const [todos, setTodos] = signal<readonly string[]>(['a', 'b', 'c', 'd']);
    const [revision, setRevision] = signal(0);
    const observed: (string | undefined)[] = [];

    enhance(root, () => {
      each(
        root,
        () => {
          revision();
          return todos();
        },
        (todo) => todo,
        (_todo, index) => {
          const li = el('li');
          text(li, () => {
            const value = todos()[index()];
            observed.push(value);
            return value;
          });
          return li;
        },
      );
    });

    // Reruns only the list effect: every row keeps its item and index.
    setRevision(1);
    observed.length = 0;

    setTodos(['b', 'c', 'd']);

    expect(observed).toEqual(['b', 'c', 'd']);
    expect([...root.children].map((li) => li.textContent)).toEqual([
      'b',
      'c',
      'd',
    ]);
  });
});

describe('region render errors', () => {
  test('initial when failure disposes its scope and removes its anchors', () => {
    const root = el('main');
    let cleanups = 0;

    expect(() => {
      when(root, true, () => {
        onCleanup(() => {
          cleanups += 1;
        });
        throw new Error('initial when render failed');
      });
    }).toThrow('initial when render failed');

    expect(cleanups).toBe(1);
    expect(root.childNodes.length).toBe(0);
  });

  test('a failed insertion removes only the nodes it inserted', () => {
    const outer = el('div');
    const page = el('section');
    const root = el('main');
    outer.append(page);
    page.append(root);
    const fresh = el('p', 'fresh');

    // `page` contains `root`, so inserting it there throws after `fresh` went in.
    expect(() => {
      when(root, true, () => [fresh, page]);
    }).toThrow(DOMException);

    expect(fresh.parentNode).toBeNull();
    expect(root.childNodes.length).toBe(0);
    expect(page.parentNode).toBe(outer);
  });

  test('failed when update rolls back the new branch and leaves the region inert', () => {
    const root = el('main');
    const [open, setOpen] = signal(false);
    const [tick, setTick] = signal(0);
    let closedCleanups = 0;
    let failedCleanups = 0;
    let failedReads = 0;

    const stop = when(
      root,
      open,
      () => {
        onCleanup(() => {
          failedCleanups += 1;
        });

        const node = el('p');
        text(node, () => {
          failedReads += 1;
          return `open:${tick()}`;
        });
        throw new Error('updated when render failed');
      },
      () => {
        onCleanup(() => {
          closedCleanups += 1;
        });
        return el('p', 'closed');
      },
    );

    expect(() => setOpen(true)).toThrow('updated when render failed');
    expect(closedCleanups).toBe(1);
    expect(failedCleanups).toBe(1);
    expect(root.querySelector('p')).toBeNull();
    expect(root.childNodes.length).toBe(2);

    const readsAfterRollback = failedReads;
    setTick(1);
    setOpen(false);
    expect(failedReads).toBe(readsAfterRollback);
    expect(root.querySelector('p')).toBeNull();

    stop();
    expect(root.childNodes.length).toBe(0);
  });

  test('initial each failure rolls back earlier rows and removes its anchors', () => {
    const root = el('ul');
    const [tick, setTick] = signal(0);
    const disposed: string[] = [];
    let reads = 0;

    expect(() => {
      each(
        root,
        ['a', 'bad'],
        (item) => item,
        (item) => {
          const value = item();
          onCleanup(() => {
            disposed.push(value);
          });

          if (value === 'bad') {
            throw new Error('initial row render failed');
          }

          const li = el('li');
          text(li, () => {
            reads += 1;
            return `${value}:${tick()}`;
          });
          return li;
        },
      );
    }).toThrow('initial row render failed');

    expect([...disposed].sort()).toEqual(['a', 'bad']);
    expect(root.childNodes.length).toBe(0);

    const readsAfterRollback = reads;
    setTick(1);
    expect(reads).toBe(readsAfterRollback);
  });

  test('an undefined list fails loudly and removes its anchors', () => {
    const root = el('ul');

    expect(() => {
      each(
        root,
        undefined as unknown as readonly string[],
        (item) => item,
        () => null,
      );
    }).toThrow(TypeError);

    expect(root.childNodes.length).toBe(0);
  });

  test('failed append rolls back new rows and returned cleanup remains complete', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['a']);
    const [tick, setTick] = signal(0);
    const disposed: string[] = [];
    let bReads = 0;

    const stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        const value = item();

        if (value === 'bad') {
          throw new Error('updated row render failed');
        }

        onCleanup(() => {
          disposed.push(value);
        });

        const li = el('li', value);
        if (value === 'b') {
          text(li, () => {
            bReads += 1;
            return `b:${tick()}`;
          });
        }
        return li;
      },
    );

    expect(() => setItems(['a', 'b', 'bad'])).toThrow(
      'updated row render failed',
    );

    expect(
      [...root.querySelectorAll('li')].map((li) => li.textContent),
    ).toEqual(['a']);
    expect(disposed).toEqual(['b']);

    const readsAfterRollback = bReads;
    setTick(1);
    expect(bReads).toBe(readsAfterRollback);

    stop();
    expect(disposed).toEqual(['b', 'a']);
    expect(root.childNodes.length).toBe(0);
  });

  test('failed mixed reconciliation preserves rows pending removal', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['a', 'old']);
    const [tick, setTick] = signal(0);
    const disposed: string[] = [];

    const stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        const value = item();

        if (value === 'bad') {
          throw new Error('mixed row render failed');
        }

        onCleanup(() => {
          disposed.push(value);
        });
        const li = el('li');
        text(li, () => `${value}:${tick()}`);
        return li;
      },
    );

    expect(() => setItems(['a', 'b', 'bad'])).toThrow(
      'mixed row render failed',
    );

    expect(
      [...root.querySelectorAll('li')].map((li) => li.textContent),
    ).toEqual(['a:0', 'old:0']);
    expect(disposed).toEqual(['b']);

    setTick(1);
    setItems(['ignored']);

    expect(
      [...root.querySelectorAll('li')].map((li) => li.textContent),
    ).toEqual(['a:1', 'old:1']);
    expect(disposed).toEqual(['b']);

    stop();
    expect(disposed).toEqual(['b', 'a', 'old']);
    expect(root.childNodes.length).toBe(0);
  });
});

// A region is driven by one controlling effect, and an effect that throws is
// disposed. Render failures are one way to get there; these are the others.
// They leave different DOM behind, but stop the region the same way: the error
// surfaces once, and later writes are ignored without another one.
describe('region errors outside render are terminal too', () => {
  interface Entry {
    readonly id: string;
    readonly label: string;
  }

  test('a throwing when() condition keeps the current branch and ignores later writes', () => {
    const root = el('main');
    const [user, setUser] = signal<{ name: string } | null>({ name: 'Ada' });

    const stop = when(
      root,
      () => (user() as { name: string }).name.length > 0,
      () => el('p', 'shown'),
      () => el('p', 'hidden'),
    );

    expect(() => setUser(null)).toThrow(TypeError);
    expect(root.textContent).toBe('shown');

    // A valid value that would flip the branch no longer reaches the region.
    expect(() => setUser({ name: '' })).not.toThrow();
    expect(root.textContent).toBe('shown');

    stop();
    expect(root.childNodes.length).toBe(0);
  });

  test('a throwing outgoing when() cleanup completes the swap, then ignores later flips', () => {
    const root = el('main');
    const [open, setOpen] = signal(true);

    const stop = when(
      root,
      open,
      () => {
        onCleanup(() => {
          throw new Error('branch cleanup failed');
        });
        return el('p', 'open');
      },
      () => el('p', 'closed'),
    );

    expect(() => setOpen(false)).toThrow('branch cleanup failed');
    expect(root.textContent).toBe('closed');

    expect(() => setOpen(true)).not.toThrow();
    expect(root.textContent).toBe('closed');

    stop();
    expect(root.childNodes.length).toBe(0);
  });

  test('a throwing each() key keeps the committed rows and ignores later updates', () => {
    const root = el('ul');
    const [entries, setEntries] = signal<readonly (Entry | null)[]>([
      { id: 'a', label: 'one' },
    ]);
    const labels = () =>
      [...root.querySelectorAll('li')].map((li) => li.textContent);

    const stop = each(
      root,
      entries,
      (entry) => (entry as Entry).id,
      (entry) => {
        const li = el('li');
        text(li, () => (entry() as Entry).label);
        return li;
      },
    );

    expect(() => setEntries([{ id: 'a', label: 'one' }, null])).toThrow(
      TypeError,
    );
    expect(labels()).toEqual(['one']);

    // Neither a new row nor a same-key replacement gets through any more.
    expect(() =>
      setEntries([
        { id: 'a', label: 'renamed' },
        { id: 'b', label: 'two' },
      ]),
    ).not.toThrow();
    expect(labels()).toEqual(['one']);

    stop();
    expect(root.childNodes.length).toBe(0);
  });

  test('a throwing each() list accessor keeps the committed rows and ignores later updates', () => {
    const root = el('ul');
    const [source, setSource] = signal<readonly Entry[] | null>([
      { id: 'a', label: 'one' },
    ]);
    const labels = () =>
      [...root.querySelectorAll('li')].map((li) => li.textContent);

    const stop = each(
      root,
      () => (source() as readonly Entry[]).filter((entry) => entry.label),
      (entry) => entry.id,
      (entry) => {
        const li = el('li');
        text(li, () => entry().label);
        return li;
      },
    );

    expect(() => setSource(null)).toThrow(TypeError);
    expect(labels()).toEqual(['one']);

    expect(() =>
      setSource([
        { id: 'a', label: 'renamed' },
        { id: 'b', label: 'two' },
      ]),
    ).not.toThrow();
    expect(labels()).toEqual(['one']);

    stop();
    expect(root.childNodes.length).toBe(0);
  });
});

describe('region teardown errors', () => {
  test('each cleanup is best-effort when a row cleanup throws', () => {
    const root = el('ul');
    const [items] = signal<readonly string[]>(['a', 'b', 'c']);
    const disposed: string[] = [];

    const stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        const value = item();
        const li = el('li', value);
        onCleanup(() => {
          disposed.push(value);
          if (value === 'b') {
            throw new Error('cleanup b failed');
          }
        });
        return li;
      },
    );

    expect(root.querySelectorAll('li').length).toBe(3);

    // The first error is rethrown, but every row is still disposed and the
    // anchors are still removed.
    expect(() => stop()).toThrow('cleanup b failed');
    expect([...disposed].sort()).toEqual(['a', 'b', 'c']);
    expect(root.querySelectorAll('li').length).toBe(0);
    expect(root.childNodes.length).toBe(0);
  });

  // Two accumulators implement "keep the first error": the per-owner one in
  // src/internal/owner.ts (captureFirstError, reached through runCleanupList)
  // and the shared sink in src/internal/error-sink.ts that each()'s teardown
  // runs every row through. Throwing from one cleanup per row would only
  // exercise the sink, because a row contributes exactly one error to it. Row
  // 'a' therefore throws twice so both are pinned by the same assertion.
  test('each teardown keeps the first error within a row and across rows', () => {
    const root = el('ul');
    const [items] = signal<readonly string[]>(['a', 'b']);
    const ran: string[] = [];

    const stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        const value = item();
        const li = el('li', value);

        if (value === 'a') {
          // Cleanups run last-registered first, and renderScope registers its
          // node removal after render returns — so within this row the order is
          // node removal, then 'a-second', then 'a-first'. The first error the
          // owner captures is therefore the one registered last.
          onCleanup(() => {
            ran.push('a-first');
            throw new Error('cleanup a-first failed');
          });
          onCleanup(() => {
            ran.push('a-second');
            throw new Error('cleanup a-second failed');
          });
        } else {
          onCleanup(() => {
            ran.push('b');
            throw new Error('cleanup b failed');
          });
        }

        return li;
      },
    );

    expect(root.querySelectorAll('li').length).toBe(2);

    // 'a-second' beats 'a-first' in the owner accumulator, and row 'a' beats
    // row 'b' in the sink. Losing either rule surfaces a different message.
    expect(() => stop()).toThrow('cleanup a-second failed');

    // Every cleanup still ran and the region is fully detached, anchors
    // included, despite three throws.
    expect(ran.sort()).toEqual(['a-first', 'a-second', 'b']);
    expect(root.childNodes.length).toBe(0);
  });

  // A thrown `undefined` must stay distinct from "no error" in the shared sink
  // too: each() collects row teardown errors there, and only its explicit
  // caught flag keeps this one from being read as a clean teardown.
  test('each teardown rethrows a row cleanup that throws undefined', () => {
    const root = el('ul');
    const [items] = signal<readonly string[]>(['a']);

    const stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        onCleanup(() => {
          throw undefined;
        });
        return el('li', item());
      },
    );

    // toThrow() cannot tell a thrown `undefined` from "did not throw", so
    // capture manually and assert the catch block actually ran.
    let threw = false;
    let caught: unknown = 'unset';

    try {
      stop();
    } catch (error) {
      threw = true;
      caught = error;
    }

    expect(threw).toBe(true);
    expect(caught).toBeUndefined();

    // Teardown still completed: the row and both anchors are gone.
    expect(root.childNodes.length).toBe(0);
  });

  test('removing a single row is best-effort when its cleanup throws', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly string[]>(['a', 'b', 'c']);

    const stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        const value = item();
        const li = el('li', value);
        if (value === 'b') {
          onCleanup(() => {
            throw new Error('cleanup b failed');
          });
        }
        return li;
      },
    );

    // Removing the throwing row surfaces the error but still updates the DOM.
    expect(() => setItems(['a', 'c'])).toThrow('cleanup b failed');
    expect(
      [...root.querySelectorAll('li')].map((li) => li.textContent),
    ).toEqual(['a', 'c']);

    // The error escaped the list's controlling effect, so that update was its
    // last: a later one is ignored, and without a second error.
    expect(() => setItems(['a', 'c', 'd'])).not.toThrow();
    expect(
      [...root.querySelectorAll('li')].map((li) => li.textContent),
    ).toEqual(['a', 'c']);

    stop();
    expect(root.childNodes.length).toBe(0);
  });

  test('when cleanup is best-effort when the branch cleanup throws', () => {
    const root = el('main');
    const [open] = signal(true);

    const stop = when(root, open, () => {
      const node = el('p', 'open');
      onCleanup(() => {
        throw new Error('branch cleanup failed');
      });
      return node;
    });

    expect(root.querySelector('p')?.textContent).toBe('open');

    // The branch DOM and the anchors are still removed despite the throw.
    expect(() => stop()).toThrow('branch cleanup failed');
    expect(root.querySelector('p')).toBeNull();
    expect(root.childNodes.length).toBe(0);
  });
});

// An owner disposes its newest children first and runs its cleanups last, and a
// region's own teardown is one of those cleanups. Until the owner reaches the
// region's controlling effect, the cleanups of everything created after it —
// the region's own branches and rows included — run while it is still live. A
// signal such a cleanup writes outside a batch reruns the controller at once,
// and the owner already rejects new work: rendering then threw an ownership
// error out of the disposal, for a region the same teardown was removing.
describe('regions torn down by their owner', () => {
  test('a branch cleanup that flips its own when() does not throw on disposal', () => {
    const root = el('main');
    const [open, setOpen] = signal(true);
    let fallbackRenders = 0;

    const dispose = enhance(root, () => {
      when(
        root,
        open,
        () => {
          // A dialog that goes away is closed.
          onCleanup(() => {
            setOpen(false);
          });
          return el('dialog', 'dialog');
        },
        () => {
          fallbackRenders += 1;
          return el('button', 'open');
        },
      );
    });

    expect(root.textContent).toBe('dialog');

    expect(() => dispose()).not.toThrow();
    // The write commits, and the region being removed renders nothing for it.
    expect(open()).toBe(false);
    expect(fallbackRenders).toBe(0);
    expect(root.childNodes.length).toBe(0);
  });

  test('a row cleanup that flips an earlier when() updates it while live and does not throw on disposal', () => {
    const root = el('main');
    const toolbar = el('div');
    const list = el('ul');
    root.append(toolbar, list);

    const [items, setItems] = signal([{ id: 1 }, { id: 2 }, { id: 3 }]);
    const [selected, setSelected] = signal<number | null>(1);
    let emptyRenders = 0;

    const dispose = enhance(root, () => {
      when(
        toolbar,
        () => selected() === null,
        () => {
          emptyRenders += 1;
          return el('p', 'Nothing selected');
        },
        () => el('p', 'Selection toolbar'),
      );

      each(
        list,
        items,
        (item) => item.id,
        (item) => {
          // A removed row cannot stay selected.
          onCleanup(() => {
            if (selected() === item().id) {
              setSelected(null);
            }
          });
          return el('li', String(item().id));
        },
      );
    });

    // While the scope is live, the cleanup drives the older region as usual.
    setItems([{ id: 2 }, { id: 3 }]);
    expect(toolbar.textContent).toBe('Nothing selected');
    expect(emptyRenders).toBe(1);

    setSelected(2);
    expect(toolbar.textContent).toBe('Selection toolbar');

    // Disposal reaches row 2 before the older when() controller, so its
    // cleanup clears the selection while that controller is still live.
    expect(() => dispose()).not.toThrow();
    expect(selected()).toBeNull();
    expect(emptyRenders).toBe(1);
    expect(toolbar.childNodes.length).toBe(0);
    expect(list.childNodes.length).toBe(0);
  });

  test('a row cleanup that adds to an earlier each() updates it while live and does not throw on disposal', () => {
    const root = el('main');
    const log = el('ol');
    const list = el('ul');
    root.append(log, list);

    const [items, setItems] = signal<readonly string[]>(['a', 'b', 'c']);
    const [entries, setEntries] = signal<readonly string[]>([]);
    let logRenders = 0;

    const dispose = enhance(root, () => {
      each(
        log,
        entries,
        (entry) => entry,
        (entry) => {
          logRenders += 1;
          return el('li', entry());
        },
      );

      each(
        list,
        items,
        (item) => item,
        (item) => {
          onCleanup(() => {
            setEntries((current) => [...current, `removed ${item()}`]);
          });
          return el('li', item());
        },
      );
    });

    // While the scope is live, the cleanup adds a row to the older list.
    setItems(['b', 'c']);
    expect(log.textContent).toBe('removed a');
    expect(logRenders).toBe(1);

    // Disposal runs the remaining row cleanups before the older each()
    // controller is disposed.
    expect(() => dispose()).not.toThrow();
    expect([...entries()].sort()).toEqual([
      'removed a',
      'removed b',
      'removed c',
    ]);
    expect(logRenders).toBe(1);
    expect(log.childNodes.length).toBe(0);
    expect(list.childNodes.length).toBe(0);
  });

  // The ordering guarantee — a region disposes what a change removed before
  // that content's own bindings rerun — has to hold during teardown as well.
  // Declining to render is not enough: the region must dispose the branch or
  // rows the write removed. Each writer below is created after its region, so
  // disposal reaches the writer's cleanup while the region is still live.
  test('a guarded when() branch is disposed before its binding sees a selection a later row cleared on disposal', () => {
    const root = el('main');
    const detail = el('div');
    const list = el('ul');
    root.append(detail, list);

    interface Item {
      readonly id: number;
      readonly name: string;
    }

    const [items] = signal<readonly Item[]>([
      { id: 1, name: 'Ada' },
      { id: 2, name: 'Grace' },
    ]);
    const [selected, setSelected] = signal<Item | null>({ id: 1, name: 'Ada' });
    const observed: (string | null)[] = [];

    const dispose = enhance(root, () => {
      when(
        detail,
        () => selected() !== null,
        () => {
          const p = el('p');
          text(p, () => {
            const current = selected();
            observed.push(current?.name ?? null);
            return `Selected: ${(current as Item).name}`;
          });
          return p;
        },
      );

      each(
        list,
        items,
        (item) => item.id,
        (item) => {
          // A removed row cannot stay selected.
          onCleanup(() => {
            if (selected()?.id === item().id) {
              setSelected(null);
            }
          });
          return el('li', item().name);
        },
      );
    });

    expect(detail.textContent).toBe('Selected: Ada');

    expect(() => dispose()).not.toThrow();
    expect(selected()).toBeNull();
    expect(observed).toEqual(['Ada']);
    expect(detail.childNodes.length).toBe(0);
    expect(list.childNodes.length).toBe(0);

    expect(() => dispose()).not.toThrow();
    expect(observed).toEqual(['Ada']);
  });

  test('a guarded when() with a fallback renders neither branch for a user a later scope signed out on disposal', () => {
    const root = el('main');
    const panel = el('section');
    const sidebar = el('aside');
    root.append(panel, sidebar);

    const [user, setUser] = signal<{ readonly name: string } | null>({
      name: 'Ada',
    });
    const observed: (string | null)[] = [];
    let fallbackRenders = 0;

    const dispose = enhance(root, () => {
      when(
        panel,
        () => user() !== null,
        () => {
          const p = el('p');
          text(p, () => {
            const current = user();
            observed.push(current?.name ?? null);
            return (current as { readonly name: string }).name;
          });
          return p;
        },
        () => {
          fallbackRenders += 1;
          return el('p', 'Signed out');
        },
      );

      // A nested scope that signs out as it is torn down.
      enhance(sidebar, () => {
        onCleanup(() => {
          setUser(null);
        });
      });
    });

    expect(panel.textContent).toBe('Ada');

    expect(() => dispose()).not.toThrow();
    expect(user()).toBeNull();
    expect(observed).toEqual(['Ada']);
    expect(fallbackRenders).toBe(0);
    expect(panel.childNodes.length).toBe(0);

    expect(() => dispose()).not.toThrow();
    expect(observed).toEqual(['Ada']);
    expect(fallbackRenders).toBe(0);
  });

  test('an each() row is disposed before its binding sees a record a later scope deleted on disposal', () => {
    const root = el('main');
    const [users, setUsers] = signal<
      Readonly<Record<string, { readonly name: string }>>
    >({
      a: { name: 'Ada' },
      b: { name: 'Grace' },
    });
    const observed: string[] = [];

    const dispose = enhance(root, () => {
      const ids = memo(() => Object.keys(users()));

      each(
        root,
        ids,
        (id) => id,
        (id) => {
          const li = el('li');
          // Reads the shared record the list is derived from, not the row's
          // own item accessor.
          text(li, () => {
            const record = users()[id()];
            observed.push(`${id()}:${record?.name ?? 'missing'}`);
            return (record as { readonly name: string }).name;
          });
          return li;
        },
      );

      // A scope that deletes a record as it is torn down.
      effect(() => {
        onCleanup(() => {
          setUsers((current) =>
            Object.fromEntries(
              Object.entries(current).filter(([id]) => id !== 'b'),
            ),
          );
        });
      });
    });

    expect(root.textContent).toBe('AdaGrace');

    expect(() => dispose()).not.toThrow();
    expect(Object.keys(users())).toEqual(['a']);
    expect(observed).not.toContain('b:missing');
    expect(root.childNodes.length).toBe(0);

    expect(() => dispose()).not.toThrow();
    expect(observed).not.toContain('b:missing');
  });

  test('a custom element callback that disposes the owner mid-insert leaves no node behind', () => {
    // The owner's teardown removes what each scope has recorded, and the node
    // being inserted is not recorded until insertBefore() returns.
    const whenRoot = el('main');
    const eachRoot = el('ul');
    const [open, setOpen] = signal(false);
    const [items, setItems] = signal<readonly string[]>(['a']);

    document.body.append(whenRoot, eachRoot);

    try {
      const disposeWhen = enhance(whenRoot, () => {
        when(whenRoot, open, () => lifecycleElement());
      });
      onLifecycle = () => {
        onLifecycle = undefined;
        disposeWhen();
      };

      expect(() => setOpen(true)).not.toThrow();
      expect(whenRoot.childNodes).toHaveLength(0);

      const disposeEach = enhance(eachRoot, () => {
        each(
          eachRoot,
          items,
          (item) => item,
          (item) => lifecycleElement(item()),
        );
      });
      onLifecycle = (node) => {
        if (node.id === 'b') {
          onLifecycle = undefined;
          disposeEach();
        }
      };

      expect(() => setItems(['a', 'b'])).not.toThrow();
      expect(eachRoot.childNodes).toHaveLength(0);
    } finally {
      whenRoot.remove();
      eachRoot.remove();
    }
  });
});

// A region keeps a reference to its parent for its whole life, so an ordinary
// DocumentFragment cannot be one: inserting it moves the anchors into the
// destination and empties the fragment, after which the region is pointing at a
// container that no longer holds it. Left unguarded this corrupted silently and
// permanently — insertion threw NotFoundError, and reordering rows replayed a
// stale node snapshot that reattached DOM a disposed scope had already removed.
describe('region parents', () => {
  test('when() rejects a DocumentFragment parent', () => {
    const [open] = signal(true);

    expect(() => {
      enhance(el('main'), () => {
        when(document.createDocumentFragment(), open, () => el('p', 'x'));
      });
    }).toThrow(/when\(\) cannot anchor to a DocumentFragment/);
  });

  test('each() rejects a DocumentFragment parent', () => {
    const [items] = signal<readonly number[]>([1]);

    expect(() => {
      enhance(el('main'), () => {
        each(
          document.createDocumentFragment(),
          items,
          (item) => item,
          (item) => el('li', String(item())),
        );
      });
    }).toThrow(/each\(\) cannot anchor to a DocumentFragment/);
  });

  test('a row builder may still assemble content in a fragment', () => {
    const root = el('main');
    const [items, setItems] = signal<readonly string[]>(['a', 'b']);
    const [open, setOpen] = signal(false);

    enhance(root, () => {
      each(
        root,
        items,
        (item) => item,
        (item) => {
          // The supported shape: build the row in a fragment, but anchor the
          // nested region to an element inside it, which travels with the row.
          const fragment = document.createDocumentFragment();
          const slot = el('span', `row${item()}`);
          fragment.append(slot);
          when(slot, open, () => el('b', `detail${item()}`));
          return fragment;
        },
      );
    });

    // One entry per row, in document order, each carrying its nested content.
    const rows = (): string[] =>
      [...root.querySelectorAll('span')].map((node) => node.textContent ?? '');

    expect(rows()).toEqual(['rowa', 'rowb']);

    // Toggle on, then reorder: the nested content moves with its row.
    setOpen(true);
    expect(rows()).toEqual(['rowadetaila', 'rowbdetailb']);

    setItems(['b', 'a']);
    expect(rows()).toEqual(['rowbdetailb', 'rowadetaila']);

    // Toggle off, then reorder again: disposed nested DOM must not come back.
    setOpen(false);
    expect(rows()).toEqual(['rowb', 'rowa']);

    setItems(['a', 'b']);
    expect(rows()).toEqual(['rowa', 'rowb']);
    expect(root.querySelectorAll('b').length).toBe(0);

    // And removal still tears the rows down cleanly.
    setItems([]);
    expect(rows()).toEqual([]);
  });

  test('when() and each() anchor directly to a ShadowRoot', () => {
    // A shadow root is a DocumentFragment too, but it never empties: inserting
    // or moving its host leaves the shadow children in place. Unlike a plain
    // fragment it therefore stays the region's real container, so both
    // operators must accept it as a parent rather than reject it.
    const host = el('div');
    document.body.append(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const [items, setItems] = signal<readonly string[]>(['a', 'b', 'c']);
    const [open, setOpen] = signal(false);

    const dispose = enhance(shadow, () => {
      when(
        shadow,
        open,
        () => el('p', 'open'),
        () => document.createTextNode('closed'),
      );
      each(
        shadow,
        items,
        (item) => item,
        (item) => el('li', item()),
      );
    });

    const rows = (): string[] =>
      [...shadow.querySelectorAll('li')].map((row) => row.textContent ?? '');

    expect(rows()).toEqual(['a', 'b', 'c']);
    expect(shadow.textContent).toContain('closed');

    // One update that moves, removes, and inserts rows inside the shadow root.
    setItems(['c', 'a', 'd']);
    expect(rows()).toEqual(['c', 'a', 'd']);

    setOpen(true);
    expect(shadow.querySelector('p')?.textContent).toBe('open');
    expect(shadow.textContent).not.toContain('closed');

    // Disposal removes every row, branch, and anchor it put there.
    dispose();
    expect(shadow.childNodes.length).toBe(0);

    host.remove();
  });
});
