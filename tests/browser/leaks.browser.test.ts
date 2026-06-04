import { afterEach, describe, expect, test } from 'vitest';
import { onCleanup, signal } from '../../src/core/index.js';
import {
  attr,
  classList,
  each,
  enhance,
  mount,
  on,
  prop,
  style,
  text,
  when,
} from '../../src/dom/index.js';
import { createIslandRuntime } from '../../src/islands/index.js';

// Leak-focused lifecycle stress for the DOM and islands surfaces. Each test
// repeats a create/update/dispose cycle and asserts that nothing accumulates:
// reactive subscribers do not survive disposal, event listeners do not pile up
// on a reused node, anchored regions return to their baseline node count, and
// island init/cleanup stays balanced. These are deterministic accounting
// checks rather than GC probes.

function el(tag: string, textContent?: string): HTMLElement {
  const node = document.createElement(tag);

  if (textContent !== undefined) {
    node.textContent = textContent;
  }

  return node;
}

// Resolves once `predicate` holds, polling on macrotasks. Used for islands
// hydration, which settles across microtasks and scheduler turns.
function waitFor(predicate: () => boolean, timeout = 1000): Promise<void> {
  const start = Date.now();

  return new Promise((resolve, reject) => {
    const tick = (): void => {
      if (predicate()) {
        resolve();
        return;
      }

      if (Date.now() - start > timeout) {
        reject(new Error('waitFor timed out'));
        return;
      }

      window.setTimeout(tick, 5);
    };

    tick();
  });
}

// Lets pending microtasks and a macrotask drain so a test can assert that
// something did NOT happen.
function settle(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 30);
  });
}

afterEach(() => {
  document.body.innerHTML = '';
});

const CYCLES = 150;

describe('binding lifecycle leaks', () => {
  test('repeated binding scopes leave no live subscribers', () => {
    const [n, setN] = signal(0);
    let reads = 0;
    const track = (): boolean => {
      reads += 1;
      return n() > 0;
    };

    for (let index = 0; index < CYCLES; index += 1) {
      const host = el('div');
      const label = el('span');
      const box = el('section');
      const input = document.createElement('input');
      host.append(label, box, input);

      const dispose = enhance(host, () => {
        text(label, () => `${track()}`);
        attr(box, 'data-state', () => `${track()}`);
        prop(input, 'value', () => `${track()}`);
        style(box, () => ({ opacity: track() ? 1 : 0 }));
        classList(box, () => ({ active: track() }));
      });

      dispose();
    }

    const before = reads;
    for (let value = 1; value <= 10; value += 1) {
      setN(value);
    }

    // No disposed text/attr/prop/style/class binding re-evaluated its accessor.
    expect(reads).toBe(before);
  });

  test('standalone binding cleanups release every helper', () => {
    // Exercises the returned-cleanup path directly (no owner scope), for every
    // accessor binding helper, not just text.
    const [n, setN] = signal(0);
    let reads = 0;
    const track = (): number => {
      reads += 1;
      return n();
    };

    for (let index = 0; index < CYCLES; index += 1) {
      const label = el('span');
      const box = el('section');
      const input = document.createElement('input');

      const cleanups = [
        text(label, () => String(track())),
        attr(box, 'data-n', () => String(track())),
        prop(input, 'value', () => String(track())),
        classList(box, () => ({ on: track() > 0 })),
        style(box, () => ({ opacity: track() > 0 ? 1 : 0 })),
      ];

      for (const cleanup of cleanups) {
        cleanup();
      }
    }

    const before = reads;
    for (let value = 1; value <= 10; value += 1) {
      setN(value);
    }

    // Each helper's returned cleanup fully unsubscribed; nothing re-ran.
    expect(reads).toBe(before);
  });

  test('event listeners do not accumulate on a reused node', () => {
    const button = el('button');
    let clicks = 0;

    for (let index = 0; index < CYCLES; index += 1) {
      const dispose = enhance(el('div'), () => {
        on(button, 'click', () => {
          clicks += 1;
        });
      });
      dispose();
    }

    button.click();

    // Every listener was removed on scope disposal; none survived.
    expect(clicks).toBe(0);
  });

  test('a live binding still updates after many disposed scopes (control)', () => {
    const [n, setN] = signal(0);
    const liveLabel = el('span');

    const liveDispose = enhance(el('div'), () => {
      text(liveLabel, () => String(n()));
    });

    for (let index = 0; index < CYCLES; index += 1) {
      const dispose = enhance(el('div'), () => {
        text(el('span'), () => String(n()));
      });
      dispose();
    }

    setN(42);
    expect(liveLabel.textContent).toBe('42');

    liveDispose();
    setN(0);
    expect(liveLabel.textContent).toBe('42');
  });
});

describe('mount replacement leaks', () => {
  test('repeated mount/dispose on one container stays at baseline', () => {
    const container = el('main');
    container.innerHTML = '<p>SSR</p>';
    const [n, setN] = signal(0);
    let cleanups = 0;
    let reads = 0;

    let dispose = (): void => {};

    for (let index = 0; index < CYCLES; index += 1) {
      dispose();
      dispose = mount(container, (root) => {
        const label = el('span');
        root.append(label);
        text(label, () => {
          reads += 1;
          return String(n());
        });
        onCleanup(() => {
          cleanups += 1;
        });
      });

      // mount() cleared the previous generation, so exactly one span exists.
      expect(container.querySelectorAll('span').length).toBe(1);
    }

    dispose();

    // Every generation was disposed: the replaced ones plus the final one.
    expect(cleanups).toBe(CYCLES);

    // mount() clears on setup, not on dispose, so the last node remains — but
    // its bindings are dead: nothing re-evaluates and its text stays frozen.
    const leftover = container.querySelector('span');
    const frozenText = leftover?.textContent;
    const before = reads;
    setN(1);
    expect(reads).toBe(before);
    expect(leftover?.textContent).toBe(frozenText);
  });
});

describe('region lifecycle leaks', () => {
  test('toggling a when region balances branch cleanups and stays at baseline', () => {
    const root = el('main');
    const [open, setOpen] = signal(false);
    let opens = 0;
    let cleanups = 0;

    const stop = when(
      root,
      open,
      () => {
        opens += 1;
        onCleanup(() => {
          cleanups += 1;
        });
        return el('p', 'open');
      },
      () => el('p', 'closed'),
    );

    const toggles = 100;
    for (let index = 0; index < toggles; index += 1) {
      setOpen(true);
      setOpen(false);
    }

    // Two comment anchors plus exactly one active branch node — never grows.
    expect(root.childNodes.length).toBe(3);
    expect(root.querySelectorAll('p').length).toBe(1);
    expect(opens).toBe(toggles);
    expect(cleanups).toBe(toggles);

    stop();
    expect(root.childNodes.length).toBe(0);
  });

  test('refilling an each list balances row cleanups and stays at baseline', () => {
    const root = el('ul');
    const [items, setItems] = signal<readonly number[]>([]);
    let created = 0;
    let disposed = 0;

    const stop = each(
      root,
      items,
      (item) => item,
      (item) => {
        created += 1;
        onCleanup(() => {
          disposed += 1;
        });
        return el('li', String(item));
      },
    );

    const rounds = 50;
    for (let index = 0; index < rounds; index += 1) {
      setItems([1, 2, 3, 4, 5]);
      expect(root.querySelectorAll('li').length).toBe(5);
      expect(root.childNodes.length).toBe(7); // 2 anchors + 5 rows

      setItems([]);
      expect(root.querySelectorAll('li').length).toBe(0);
      expect(root.childNodes.length).toBe(2); // just the anchors
    }

    // Each round used fresh keys (the previous rows were disposed), so creates
    // and disposes stay balanced and bounded.
    expect(created).toBe(rounds * 5);
    expect(disposed).toBe(rounds * 5);

    stop();
    expect(root.childNodes.length).toBe(0);
  });

  test('repeated region create/dispose on a reused container returns to empty', () => {
    const root = el('ul');
    const [items] = signal<readonly number[]>([1, 2, 3]);

    for (let index = 0; index < CYCLES; index += 1) {
      const stop = each(
        root,
        items,
        (item) => item,
        (item) => el('li', String(item)),
      );

      expect(root.querySelectorAll('li').length).toBe(3);

      stop();
      expect(root.childNodes.length).toBe(0);
    }
  });
});

describe('islands lifecycle leaks', () => {
  test('repeated start/destroy cycles balance init and cleanup', async () => {
    document.body.innerHTML = '<div data-island="demo"></div>';
    let inits = 0;
    let cleanups = 0;

    const rounds = 25;
    for (let index = 0; index < rounds; index += 1) {
      const runtime = createIslandRuntime({
        resolve: async () => ({
          init() {
            inits += 1;
            return () => {
              cleanups += 1;
            };
          },
        }),
      });

      runtime.start(document);
      await waitFor(() => inits === index + 1);

      runtime.destroy();
      expect(cleanups).toBe(index + 1);
    }

    expect(inits).toBe(rounds);
    expect(cleanups).toBe(rounds);
  });

  test('repeated load cancellation never leaks a pending hydration', async () => {
    document.body.innerHTML = '<div data-island="demo"></div>';
    let inits = 0;

    const runtime = createIslandRuntime({
      resolve: async () => ({
        init() {
          inits += 1;
          return undefined;
        },
      }),
    });

    for (let index = 0; index < 100; index += 1) {
      const cleanup = runtime.start(document);
      // Cancel synchronously, before the microtask-scheduled load fires.
      cleanup();
    }

    await settle();
    expect(inits).toBe(0);

    runtime.destroy();
  });

  test('disposing mid-load runs the stale cleanup on every cycle', async () => {
    document.body.innerHTML = '<div data-island="demo"></div>';
    let staleCleanups = 0;

    const rounds = 15;
    for (let index = 0; index < rounds; index += 1) {
      let initStarted = false;
      let releaseInit = (): void => {};
      const initGate = new Promise<void>((resolve) => {
        releaseInit = resolve;
      });

      const runtime = createIslandRuntime({
        onError: () => {},
        resolve: async () => ({
          init: async () => {
            initStarted = true;
            await initGate;
            return () => {
              staleCleanups += 1;
            };
          },
        }),
      });

      runtime.start(document);
      await waitFor(() => initStarted);

      // Dispose while init is in flight: the resolved cleanup is stale and must
      // still run rather than being retained as an active island.
      runtime.destroy();
      releaseInit();

      await waitFor(() => staleCleanups === index + 1);
    }

    expect(staleCleanups).toBe(rounds);
  });

  test('repeated failures retry without accumulating scheduled entries', async () => {
    document.body.innerHTML = '<div data-island="demo"></div>';
    let attempts = 0;
    let inits = 0;
    let fail = true;
    const errors: unknown[] = [];

    const runtime = createIslandRuntime({
      onError: (error) => {
        errors.push(error);
      },
      resolve: async () => {
        attempts += 1;

        if (fail) {
          throw new Error('resolve failed');
        }

        return {
          init() {
            inits += 1;
            return undefined;
          },
        };
      },
    });

    // Each failing rescan must retry — not pile up and not block a later
    // success once resolve starts succeeding.
    for (let index = 0; index < 5; index += 1) {
      runtime.start(document);
      await waitFor(() => attempts === index + 1);
      await waitFor(() => errors.length === index + 1);
    }

    fail = false;
    runtime.start(document);
    await waitFor(() => inits === 1);

    expect(attempts).toBe(6);

    runtime.destroy();
  });
});
