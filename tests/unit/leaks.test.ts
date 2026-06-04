import { describe, expect, test } from 'vitest';
import { effect, memo, onCleanup, root, signal } from '../../src/core/index.js';

// Leak-focused accounting for the core graph and owner tree. These stress
// repeated create/update/dispose cycles and assert that disposed reactive nodes
// leave no live subscriptions and that owner teardown balances cleanups.
//
// The approach is deterministic, not GC-probing: a leaked subscription surfaces
// as an effect or memo that keeps running after its owner is gone, and an
// unbalanced teardown surfaces directly as a mismatched cleanup count. A
// "control" test proves the signals can still wake a live subscriber, so the
// other assertions cannot pass simply because nothing reacts.

const CYCLES = 200;

describe('core lifecycle leak accounting', () => {
  test('repeated effect create/dispose leaves no live subscribers', () => {
    const [n, setN] = signal(0);
    let runs = 0;

    for (let index = 0; index < CYCLES; index += 1) {
      const dispose = effect(() => {
        n();
        runs += 1;
      });
      dispose();
    }

    // Each effect ran exactly once (on creation); none survived disposal.
    expect(runs).toBe(CYCLES);

    const before = runs;
    for (let value = 1; value <= 10; value += 1) {
      setN(value);
    }
    expect(runs).toBe(before);
  });

  test('a live effect still reacts after many disposed siblings (control)', () => {
    const [n, setN] = signal(0);
    let liveRuns = 0;

    const dispose = effect(() => {
      n();
      liveRuns += 1;
    });

    for (let index = 0; index < CYCLES; index += 1) {
      const disposeSibling = effect(() => {
        n();
      });
      disposeSibling();
    }

    const before = liveRuns;
    setN(1);
    expect(liveRuns).toBe(before + 1);

    dispose();
    setN(2);
    expect(liveRuns).toBe(before + 1);
  });

  test('root disposal balances per-run cleanups across cycles', () => {
    const [n, setN] = signal(0);
    let runs = 0;
    let cleanups = 0;

    for (let index = 0; index < CYCLES; index += 1) {
      const dispose = root((teardown) => {
        effect(() => {
          n();
          runs += 1;
          onCleanup(() => {
            cleanups += 1;
          });
        });
        return teardown;
      });
      dispose();
    }

    expect(runs).toBe(CYCLES);
    expect(cleanups).toBe(CYCLES);

    const before = runs;
    setN(1);
    expect(runs).toBe(before);
  });

  test('disposing a root tears down every nested effect at once', () => {
    const [n, setN] = signal(0);
    const fanout = 50;
    let runs = 0;

    const dispose = root((teardown) => {
      for (let index = 0; index < fanout; index += 1) {
        effect(() => {
          n();
          runs += 1;
        });
      }
      return teardown;
    });

    expect(runs).toBe(fanout);

    setN(1);
    expect(runs).toBe(fanout * 2);

    dispose();
    setN(2);
    expect(runs).toBe(fanout * 2);
  });

  test('memos do not recompute after their owner is disposed', () => {
    const [n, setN] = signal(0);
    let computes = 0;

    for (let index = 0; index < CYCLES; index += 1) {
      const dispose = root((teardown) => {
        const doubled = memo(() => {
          computes += 1;
          return n() * 2;
        });
        effect(() => {
          doubled();
        });
        return teardown;
      });
      dispose();
    }

    // Each memo computed once, when its effect first read it.
    expect(computes).toBe(CYCLES);

    const before = computes;
    for (let value = 1; value <= 10; value += 1) {
      setN(value);
    }
    expect(computes).toBe(before);
  });

  test('every cleanup registered in a single run fires on disposal', () => {
    let cleanups = 0;

    const dispose = root((teardown) => {
      effect(() => {
        for (let index = 0; index < 100; index += 1) {
          onCleanup(() => {
            cleanups += 1;
          });
        }
      });
      return teardown;
    });

    dispose();
    expect(cleanups).toBe(100);
  });
});
