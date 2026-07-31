import { describe, expect, test } from 'vitest';
import {
  batch,
  effect,
  memo,
  onCleanup,
  root,
  signal,
  untrack,
} from '../../src/core/index.js';

describe('core reactivity', () => {
  test('effects rerun when tracked signals change and stop after disposal', () => {
    const [count, setCount] = signal(0);
    const values: number[] = [];

    const dispose = effect(() => {
      values.push(count());
    });

    setCount(1);
    setCount(1);

    expect(values).toEqual([0, 1]);

    dispose();
    setCount(2);

    expect(values).toEqual([0, 1]);
  });

  test('same-value signal writes do not rerun subscribers', () => {
    const [count, setCount] = signal(0);
    let runs = 0;

    effect(() => {
      count();
      runs += 1;
    });

    expect(setCount(0)).toBe(0);
    expect(runs).toBe(1);

    setCount(1);
    expect(runs).toBe(2);

    setCount(1);
    expect(runs).toBe(2);
  });

  test('function-valued signals use the updater wrapper convention', () => {
    const initial = (): number => 1;
    const next = (): number => 2;
    const [current, setCurrent] = signal(initial);

    expect(current()).toBe(initial);
    setCurrent(() => next);
    expect(current()).toBe(next);
  });

  test('batch coalesces effect reruns until the outer batch exits', () => {
    const [count, setCount] = signal(0);
    const values: number[] = [];

    effect(() => {
      values.push(count());
    });

    batch(() => {
      setCount(1);
      setCount(2);
    });

    expect(values).toEqual([0, 2]);
  });

  test('nested batches defer flushing until the outermost batch exits', () => {
    const [count, setCount] = signal(0);
    const values: number[] = [];

    effect(() => {
      values.push(count());
    });

    batch(() => {
      setCount(1);

      batch(() => {
        setCount(2);
      });

      expect(values).toEqual([0]);
      setCount(3);
    });

    expect(values).toEqual([0, 3]);
  });

  test('memos are lazy, cached, and recompute on demand', () => {
    const [count, setCount] = signal(1);
    let runs = 0;

    const doubled = memo(() => {
      runs += 1;
      return count() * 2;
    });

    expect(runs).toBe(0);
    expect(doubled()).toBe(2);
    expect(doubled()).toBe(2);
    expect(runs).toBe(1);

    setCount(2);

    expect(runs).toBe(1);
    expect(doubled()).toBe(4);
    expect(runs).toBe(2);
  });

  test('memo equality collapses unchanged diamond dependencies', () => {
    const [count, setCount] = signal(1);
    let parityRuns = 0;
    let leftRuns = 0;
    let rightRuns = 0;
    let effectRuns = 0;

    const parity = memo(() => {
      parityRuns += 1;
      return count() % 2;
    });
    const left = memo(() => {
      leftRuns += 1;
      return parity();
    });
    const right = memo(() => {
      rightRuns += 1;
      return parity();
    });

    effect(() => {
      effectRuns += 1;
      left();
      right();
    });

    expect([parityRuns, leftRuns, rightRuns, effectRuns]).toEqual([1, 1, 1, 1]);

    setCount(3);

    expect([parityRuns, leftRuns, rightRuns, effectRuns]).toEqual([2, 1, 1, 1]);

    setCount(4);

    expect([parityRuns, leftRuns, rightRuns, effectRuns]).toEqual([3, 2, 2, 2]);
  });

  test('memos that throw stay dirty and can retry later', () => {
    const [value, setValue] = signal(1);
    let runs = 0;

    const guarded = memo(() => {
      runs += 1;

      if (value() === 2) {
        throw new Error('memo failed');
      }

      return value();
    });

    expect(guarded()).toBe(1);

    setValue(2);

    expect(() => guarded()).toThrow('memo failed');
    expect(() => guarded()).toThrow('memo failed');
    expect(runs).toBe(3);

    setValue(3);

    expect(guarded()).toBe(3);
    expect(runs).toBe(4);
  });

  test('a disposed memo keeps serving its last cached value', () => {
    const [count, setCount] = signal(1);
    let disposeRoot!: () => void;
    let readMemo!: () => number;
    let runs = 0;

    root((dispose) => {
      disposeRoot = dispose;
      readMemo = memo(() => {
        runs += 1;
        return count() * 2;
      });
    });

    expect(readMemo()).toBe(2);
    disposeRoot();
    setCount(2);

    expect(readMemo()).toBe(2);
    expect(runs).toBe(1);
  });

  test('reading a disposed memo without a cached value throws', () => {
    let disposeRoot!: () => void;
    let readMemo!: () => number;
    let runs = 0;

    root((dispose) => {
      disposeRoot = dispose;
      readMemo = memo(() => {
        runs += 1;
        return 1;
      });
    });

    disposeRoot();

    expect(() => {
      readMemo();
    }).toThrow('Cannot read a disposed memo.');
    expect(runs).toBe(0);
  });

  test('onCleanup outside any owner is a silent no-op by contract', () => {
    let calls = 0;

    // No root/effect/enhance scope is active here. The registration is
    // deliberately dropped without throwing or logging — RUNTIME-07 locks
    // this as the documented contract in every build.
    expect(() => {
      onCleanup(() => {
        calls += 1;
      });
    }).not.toThrow();

    // Owned work elsewhere is unaffected, and the dropped cleanup never runs.
    const dispose = root((disposeRoot) => {
      onCleanup(() => {
        calls += 10;
      });
      return disposeRoot;
    });

    dispose();
    expect(calls).toBe(10);
  });

  test('a memo error during dependency checking disposes its effect', () => {
    const [value, setValue] = signal(0);
    let effectRuns = 0;
    let effectCleanups = 0;

    const guarded = memo(() => {
      const current = value();

      if (current === 1) {
        throw new Error('memo failed');
      }

      return current;
    });

    effect(() => {
      guarded();
      effectRuns += 1;

      onCleanup(() => {
        effectCleanups += 1;
      });
    });

    expect(() => setValue(1)).toThrow('memo failed');
    expect(effectRuns).toBe(1);
    expect(effectCleanups).toBe(1);

    setValue(2);
    expect(effectRuns).toBe(1);
    expect(effectCleanups).toBe(1);

    // The memo retains its documented retry behavior even though the failed
    // dependent effect is permanently disposed.
    expect(guarded()).toBe(2);
  });

  test('untrack suppresses dependency collection without hiding current values', () => {
    const [tracked, setTracked] = signal(0);
    const [ignored, setIgnored] = signal(0);
    const values: Array<[number, number]> = [];

    effect(() => {
      values.push([tracked(), untrack(() => ignored())]);
    });

    setIgnored(1);
    expect(values).toEqual([[0, 0]]);

    setTracked(1);
    expect(values).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  test('effect cleanups run before reruns and on disposal', () => {
    const [count, setCount] = signal(0);
    const calls: string[] = [];

    const dispose = effect(() => {
      const value = count();
      calls.push(`run ${value}`);

      onCleanup(() => {
        calls.push(`cleanup ${value}`);
      });
    });

    setCount(1);
    dispose();

    expect(calls).toEqual(['run 0', 'cleanup 0', 'run 1', 'cleanup 1']);
  });

  test('effect-returned cleanups run before reruns and on disposal', () => {
    const [count, setCount] = signal(0);
    const calls: string[] = [];

    const dispose = effect(() => {
      const value = count();
      calls.push(`run ${value}`);

      return () => {
        calls.push(`cleanup ${value}`);
      };
    });

    setCount(1);
    dispose();

    expect(calls).toEqual(['run 0', 'cleanup 0', 'run 1', 'cleanup 1']);
  });

  test('root disposal tears down owned effects', () => {
    const [count, setCount] = signal(0);
    let runs = 0;

    const dispose = root((disposeRoot) => {
      effect(() => {
        count();
        runs += 1;
      });

      return disposeRoot;
    });

    setCount(1);
    expect(runs).toBe(2);

    dispose();
    setCount(2);

    expect(runs).toBe(2);
  });

  test('owned effects cannot detach after their root is disposed during setup', () => {
    const [count, setCount] = signal(0);
    let runs = 0;

    expect(() => {
      root((dispose) => {
        dispose();
        effect(() => {
          count();
          runs += 1;
        });
      });
    }).toThrow(
      'Cannot create or register owned work after its owner has been disposed.',
    );

    setCount(1);
    expect(runs).toBe(0);
  });

  test('cleanup registration fails after a root closes during setup', () => {
    let cleanups = 0;

    expect(() => {
      root((dispose) => {
        dispose();
        onCleanup(() => {
          cleanups += 1;
        });
      });
    }).toThrow(
      'Cannot create or register owned work after its owner has been disposed.',
    );

    expect(cleanups).toBe(0);
  });

  test('child roots cannot detach after their parent closes during setup', () => {
    let childRuns = 0;

    expect(() => {
      root((dispose) => {
        dispose();
        root(() => {
          childRuns += 1;
        });
      });
    }).toThrow(
      'Cannot create or register owned work after its owner has been disposed.',
    );

    expect(childRuns).toBe(0);
  });

  test('memos cannot detach after their owner closes during setup', () => {
    expect(() => {
      root((dispose) => {
        dispose();
        memo(() => 1);
      });
    }).toThrow(
      'Cannot create or register owned work after its owner has been disposed.',
    );
  });

  test('parent root disposal tears down nested child roots', () => {
    const calls: string[] = [];
    let disposeParent!: () => void;

    root((dispose) => {
      disposeParent = dispose;

      onCleanup(() => {
        calls.push('parent cleanup');
      });

      root(() => {
        onCleanup(() => {
          calls.push('child cleanup');
        });
      });
    });

    disposeParent();

    expect(calls).toEqual(['child cleanup', 'parent cleanup']);
  });

  test('parent root disposal tolerates an already disposed child root', () => {
    const calls: string[] = [];
    let disposeParent!: () => void;
    let disposeChild!: () => void;

    root((dispose) => {
      disposeParent = dispose;

      onCleanup(() => {
        calls.push('parent cleanup');
      });

      root((disposeInner) => {
        disposeChild = disposeInner;

        onCleanup(() => {
          calls.push('child cleanup');
        });
      });
    });

    disposeChild();
    disposeParent();

    expect(calls).toEqual(['child cleanup', 'parent cleanup']);
  });

  test('owner disposal remains best-effort after a child cleanup throws', () => {
    const calls: string[] = [];
    let disposeParent!: () => void;

    root((dispose) => {
      disposeParent = dispose;

      onCleanup(() => {
        calls.push('parent cleanup');
      });

      root(() => {
        onCleanup(() => {
          calls.push('healthy child cleanup');
        });
      });

      root(() => {
        onCleanup(() => {
          calls.push('failing child cleanup');
          throw new Error('child cleanup failed');
        });
      });
    });

    expect(disposeParent).toThrow('child cleanup failed');
    expect(calls).toEqual([
      'failing child cleanup',
      'healthy child cleanup',
      'parent cleanup',
    ]);
  });

  test('effects that throw on initial run are disposed before propagating', () => {
    const [count, setCount] = signal(0);
    let runs = 0;

    expect(() => {
      effect(() => {
        count();
        runs += 1;
        throw new Error('boom');
      });
    }).toThrow('boom');

    setCount(1);

    expect(runs).toBe(1);
  });

  test('Promise-returning effect and root callbacks fail and dispose ownership', () => {
    const [count, setCount] = signal(0);
    let effectRuns = 0;
    let effectCleanups = 0;
    let rootCleanups = 0;

    const hiddenEffectPromise = (() => {
      count();
      effectRuns += 1;
      onCleanup(() => {
        effectCleanups += 1;
      });
      return Promise.resolve();
    }) as () => void;

    expect(() => effect(hiddenEffectPromise)).toThrow(
      'effect() callback must be synchronous',
    );
    expect(effectCleanups).toBe(1);

    setCount(1);
    expect(effectRuns).toBe(1);

    const hiddenRootPromise = ((_dispose: () => void) => {
      onCleanup(() => {
        rootCleanups += 1;
      });
      return Promise.resolve();
    }) as (_dispose: () => void) => void;

    expect(() => root(hiddenRootPromise)).toThrow(
      'root() callback must be synchronous',
    );
    expect(rootCleanups).toBe(1);
  });

  test('flush keeps draining newly queued effects before rethrowing errors', () => {
    const [source, setSource] = signal(0);
    const [next, setNext] = signal(0);
    const calls: string[] = [];

    effect(() => {
      if (source() > 0) {
        calls.push('throwing effect');
        throw new Error('planned failure');
      }
    });

    effect(() => {
      if (source() > 0) {
        calls.push('scheduling effect');
        setNext(1);
      }
    });

    effect(() => {
      if (next() > 0) {
        calls.push('queued effect');
      }
    });

    expect(() => {
      setSource(1);
    }).toThrow('planned failure');

    expect(calls).toEqual([
      'throwing effect',
      'scheduling effect',
      'queued effect',
    ]);
  });

  test('cleanup errors during rerun are treated as effect errors', () => {
    const [source, setSource] = signal(0);
    const [next, setNext] = signal(0);
    const calls: string[] = [];

    effect(() => {
      source();

      onCleanup(() => {
        calls.push('cleanup failed');
        throw new Error('cleanup failed');
      });
    });

    effect(() => {
      if (source() > 0) {
        calls.push('scheduling effect');
        setNext(1);
      }
    });

    effect(() => {
      if (next() > 0) {
        calls.push('queued effect');
      }
    });

    expect(() => {
      setSource(1);
    }).toThrow('cleanup failed');

    expect(calls).toEqual([
      'cleanup failed',
      'scheduling effect',
      'queued effect',
    ]);
  });

  test('batch flushes queued work before rethrowing callback errors', () => {
    const [count, setCount] = signal(0);
    const values: number[] = [];

    effect(() => {
      values.push(count());
    });

    expect(() => {
      batch(() => {
        setCount(1);
        throw new Error('batch failed');
      });
    }).toThrow('batch failed');

    expect(values).toEqual([0, 1]);
  });

  test('batch preserves its callback error when the final flush also fails', () => {
    const [count, setCount] = signal(0);
    let effectRuns = 0;

    effect(() => {
      effectRuns += 1;

      if (count() > 0) {
        throw new Error('effect failed');
      }
    });

    expect(() => {
      batch(() => {
        setCount(1);
        throw new Error('batch failed');
      });
    }).toThrow('batch failed');

    expect(effectRuns).toBe(2);
  });

  test('subscriber snapshots tolerate mid-flush subscription changes', () => {
    const [source, setSource] = signal(0);
    const [enabled, setEnabled] = signal(true);
    const calls: string[] = [];

    effect(() => {
      calls.push('toggle');

      if (source() > 0) {
        setEnabled(false);
      }
    });

    effect(() => {
      if (enabled()) {
        calls.push(`conditional ${source()}`);
      } else {
        calls.push('conditional off');
      }
    });

    setSource(1);
    setSource(2);

    expect(calls).toEqual([
      'toggle',
      'conditional 0',
      'toggle',
      'conditional off',
      'toggle',
    ]);
  });

  test('direct re-entrant memo reads fail loudly', () => {
    let read!: () => number;
    read = memo(() => read());

    expect(() => {
      read();
    }).toThrow('Circular reactive update detected.');
  });

  test('self-triggering effects stop at the update-depth limit', () => {
    const [count, setCount] = signal(0);

    expect(() => {
      effect(() => {
        setCount(count() + 1);
      });
    }).toThrow('Reactive update depth exceeded.');
  });

  test('large fan-out is not mistaken for a recursive update', () => {
    const [source, setSource] = signal(0);
    const fanout = 1_001;
    const runs = Array.from({ length: fanout }, () => 0);
    const disposers: Array<() => void> = [];

    for (let index = 0; index < fanout; index += 1) {
      disposers.push(
        effect(() => {
          source();
          runs[index] = (runs[index] ?? 0) + 1;
        }),
      );
    }

    expect(() => setSource(1)).not.toThrow();
    expect(runs.every((count) => count === 2)).toBe(true);

    // The full subscriber set remains live after the first wide flush.
    expect(() => setSource(2)).not.toThrow();
    expect(runs.every((count) => count === 3)).toBe(true);

    for (const dispose of disposers) {
      dispose();
    }
  });

  test('wide flushes do not remove queue entries from the front', () => {
    const [source, setSource] = signal(0);
    const disposers = Array.from({ length: 32 }, () =>
      effect(() => {
        source();
      }),
    );
    const originalShift = Array.prototype.shift;

    Array.prototype.shift = (): never => {
      throw new Error('front-removal makes a wide queue superlinear');
    };

    try {
      expect(() => setSource(1)).not.toThrow();
    } finally {
      Array.prototype.shift = originalShift;
    }

    for (const dispose of disposers) {
      dispose();
    }
  });

  test('a thrown undefined surfaces from a flushed effect rerun', () => {
    const [n, setN] = signal(0);

    // Clean on the initial run; a later write reschedules it through the flush
    // queue, where the error is aggregated — the path that used to read a
    // thrown `undefined` as "no error" and swallow it.
    effect(() => {
      if (n() > 0) {
        throw undefined;
      }
    });

    let threw = false;
    let caught: unknown = 'unset';

    try {
      setN(1);
    } catch (error) {
      threw = true;
      caught = error;
    }

    expect(threw).toBe(true);
    expect(caught).toBeUndefined();
  });

  test('a thrown undefined surfaces from an owner cleanup on disposal', () => {
    const dispose = root((teardown) => {
      onCleanup(() => {
        throw undefined;
      });

      return teardown;
    });

    let threw = false;
    let caught: unknown = 'unset';

    try {
      dispose();
    } catch (error) {
      threw = true;
      caught = error;
    }

    expect(threw).toBe(true);
    expect(caught).toBeUndefined();
  });

  test('batch rethrows a thrown undefined from its callback', () => {
    let threw = false;
    let caught: unknown = 'unset';

    try {
      batch(() => {
        throw undefined;
      });
    } catch (error) {
      threw = true;
      caught = error;
    }

    expect(threw).toBe(true);
    expect(caught).toBeUndefined();
  });
});
