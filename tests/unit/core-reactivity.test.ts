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

  // Disposal removes only the disposed node from its sources; every other
  // subscriber of the same signal keeps reacting.
  test('disposing one effect leaves its sibling subscribers live', () => {
    const [count, setCount] = signal(0);
    let liveRuns = 0;
    let disposedRuns = 0;

    const stop = effect(() => {
      count();
      liveRuns += 1;
    });

    const disposeSibling = effect(() => {
      count();
      disposedRuns += 1;
    });

    disposeSibling();
    setCount(1);

    expect(disposedRuns).toBe(1);
    expect(liveRuns).toBe(2);

    stop();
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

  // Only NaN and -0 tell Object.is apart from ===. Each write is checked on its
  // own: with ===, NaN's extra rerun and the missed -0 rerun would cancel out.
  test('signal writes and memo results compare with Object.is', () => {
    const [value, setValue] = signal(Number.NaN);
    const [input, setInput] = signal('a');
    const parsed = memo(() => Number(input()));
    let valueRuns = 0;
    let parsedRuns = 0;

    effect(() => {
      value();
      valueRuns += 1;
    });
    effect(() => {
      parsed();
      parsedRuns += 1;
    });

    setValue(Number.NaN); // NaN is NaN: the effect does not rerun
    expect(valueRuns).toBe(1);
    setValue(0);
    expect(valueRuns).toBe(2);
    setValue(-0); // 0 and -0 differ: the effect reruns
    expect(valueRuns).toBe(3);

    setInput('b'); // the memo is still NaN: its reader does not rerun
    expect(parsedRuns).toBe(1);
    setInput('0');
    expect(parsedRuns).toBe(2);
    setInput('-0'); // the memo goes from 0 to -0: its reader reruns
    expect(parsedRuns).toBe(3);
  });

  test('a memo that keeps returning undefined does not rerun its readers', () => {
    const [names, setNames] = signal(['Ada', 'Grace']);
    const admin = memo(() => names().find((name) => name === 'Root'));
    const seen: Array<string | undefined> = [];

    effect(() => {
      seen.push(admin());
    });

    setNames(['Linus']); // still no match: its reader does not rerun
    expect(seen).toEqual([undefined]);

    setNames(['Root']);
    expect(seen).toEqual([undefined, 'Root']);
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

  test('memos read inside a batch see the pending write, not the flush', () => {
    const [count, setCount] = signal(1);
    const doubled = memo(() => count() * 2);
    const insideBatch: number[] = [];

    expect(doubled()).toBe(2);

    batch(() => {
      setCount(5);
      // Effects are deferred to the flush, but memos are pull-based: reading
      // one mid-batch must recompute against the write that already landed
      // rather than serve the value cached before it.
      insideBatch.push(doubled());
      setCount(6);
      insideBatch.push(doubled());
    });

    expect(insideBatch).toEqual([10, 12]);
    expect(doubled()).toBe(12);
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
    // Recomputation counts alone cannot distinguish a glitch-free update from
    // one that observes a half-updated graph, because both branches rerun
    // either way. Recording what the effect actually saw pins the values too:
    // a torn read would surface here as an intermediate pair like "0/1".
    const observed: string[] = [];

    const parity = memo(() => {
      parityRuns += 1;
      return count() % 2;
    });
    const left = memo(() => {
      leftRuns += 1;
      return `L${parity()}`;
    });
    const right = memo(() => {
      rightRuns += 1;
      return `R${parity()}`;
    });

    effect(() => {
      effectRuns += 1;
      observed.push(`${left()}/${right()}`);
    });

    expect([parityRuns, leftRuns, rightRuns, effectRuns]).toEqual([1, 1, 1, 1]);
    expect(observed).toEqual(['L1/R1']);

    setCount(3);

    expect([parityRuns, leftRuns, rightRuns, effectRuns]).toEqual([2, 1, 1, 1]);
    expect(observed).toEqual(['L1/R1']);

    setCount(4);

    expect([parityRuns, leftRuns, rightRuns, effectRuns]).toEqual([3, 2, 2, 2]);
    expect(observed).toEqual(['L1/R1', 'L0/R0']);
  });

  test('memos drop dependencies from the branch they no longer take', () => {
    const [useLeft, setUseLeft] = signal(true);
    const [left, setLeft] = signal('L1');
    const [right, setRight] = signal('R1');
    const observed: string[] = [];
    let runs = 0;

    const branch = memo(() => {
      runs += 1;
      return useLeft() ? left() : right();
    });

    effect(() => {
      observed.push(branch());
    });

    expect([observed, runs]).toEqual([['L1'], 1]);

    setUseLeft(false);

    expect([observed, runs]).toEqual([['L1', 'R1'], 2]);

    // The untaken branch must be fully detached: writing to it may not
    // recompute the memo, let alone rerun the effect.
    setLeft('L2');

    expect([observed, runs]).toEqual([['L1', 'R1'], 2]);

    setRight('R2');

    expect([observed, runs]).toEqual([['L1', 'R1', 'R2'], 3]);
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

  // A memo's finalizer lives on its own child owner, so disposal must reach it
  // through disposeChildren() before the enclosing owner's cleanups run. Leave
  // the memo *dirty* at teardown: a memo that was still live would recompute
  // against the newer signal value, so the cached answer is what distinguishes
  // child-first disposal from cleanup-first disposal.
  test('an enclosing cleanup can read a memo cached by its child owner', () => {
    const [count, setCount] = signal(1);
    let disposeRoot!: () => void;
    let persisted: number | undefined;
    let runsAtCleanup = 0;
    let runs = 0;

    root((dispose) => {
      disposeRoot = dispose;
      const doubled = memo(() => {
        runs += 1;
        return count() * 2;
      });

      expect(doubled()).toBe(2);

      onCleanup(() => {
        persisted = doubled();
        runsAtCleanup = runs;
      });
    });

    setCount(5);
    disposeRoot();

    // A live memo would have recomputed to 10 on this read.
    expect(persisted).toBe(2);
    expect(runsAtCleanup).toBe(1);
  });

  // Permanent disposal runs an owner's finalizers before disposing its
  // children, so a graph node leaves the dependency graph before child
  // cleanups can trigger more reactive work. A child cleanup that writes its
  // parent's own dependency must therefore neither rerun the parent nor
  // surface an ownership error out of the disposal.
  test('a child cleanup writing its parent effect dependency does not rerun it on disposal', () => {
    const [source, setSource] = signal(0);
    let runs = 0;

    const dispose = root((disposeRoot) => {
      effect(() => {
        source();
        runs += 1;

        effect(() => {
          onCleanup(() => {
            setSource((value) => value + 1);
          });
        });
      });

      return disposeRoot;
    });

    expect(runs).toBe(1);

    expect(() => {
      dispose();
    }).not.toThrow();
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

  // A computation may dispose its own owner mid-run. The finalizer moves the
  // node to 'disposed' while recomputeMemo() is still on the stack, so the
  // recompute must not write the state back and resurrect a dead memo. Reads
  // cannot see the difference — a resurrected memo serves the same cache — so
  // this pins the value contract only; the resurrection itself is caught by
  // the mid-read probe in cleanup-handle-retention.test.ts.
  test('a memo that disposes its owner and succeeds keeps its cached value', () => {
    let read!: () => number;
    let runs = 0;

    root((dispose) => {
      read = memo(() => {
        runs += 1;
        dispose();
        return 7;
      });
      return dispose;
    });

    expect(read()).toBe(7);
    expect(read()).toBe(7);
    // Served from cache, not recomputed.
    expect(runs).toBe(1);
  });

  test('a memo that disposes its owner and throws reports the disposed error', () => {
    let read!: () => number;
    let runs = 0;

    root((dispose) => {
      read = memo<number>(() => {
        runs += 1;
        dispose();
        throw new Error('boom');
      });
      return dispose;
    });

    expect(() => {
      read();
    }).toThrow('boom');

    // Nothing was ever cached, so the memo cannot serve a value — and it must
    // not silently hand back `undefined` or retry against a disposed owner.
    expect(() => {
      read();
    }).toThrow('Cannot read a disposed memo.');
    expect(runs).toBe(1);
  });

  test('a memo error stays retryable while its owner is still active', () => {
    let attempts = 0;
    let read!: () => number;

    const dispose = root((disposeRoot) => {
      read = memo(() => {
        attempts += 1;

        if (attempts < 2) {
          throw new Error('transient');
        }

        return 99;
      });
      return disposeRoot;
    });

    expect(() => {
      read();
    }).toThrow('transient');
    expect(read()).toBe(99);
    expect(attempts).toBe(2);

    dispose();
  });

  // Dependency validation recomputes upstream memos, so a *different* node's
  // computation can dispose the owner shared with the node being validated.
  // The validating node must notice and stop, rather than writing its state
  // back and carrying on as if it were still live.
  test('a memo disposed by an upstream memo still serves its cached value', () => {
    for (const upstreamChanges of [false, true]) {
      const [tick, setTick] = signal(0);
      let downstream!: () => number;

      root((dispose) => {
        const upstream = memo(() => {
          const value = tick();

          if (value > 0) {
            dispose(); // disposes the root owning both memos
          }

          return upstreamChanges ? value : 5;
        });

        downstream = memo(() => upstream() + 100);
        return dispose;
      });

      const cached = downstream();
      setTick(1);

      // Whether or not the upstream value changed, the downstream memo is now
      // disposed and must answer from cache — not throw on its nulled `fn`.
      expect(downstream()).toBe(cached);
    }
  });

  test('an effect disposed by an upstream memo stops without throwing', () => {
    for (const upstreamChanges of [false, true]) {
      const [tick, setTick] = signal(0);
      let runs = 0;

      root((dispose) => {
        const upstream = memo(() => {
          const value = tick();

          if (value > 0) {
            dispose(); // disposes the root owning the memo and the effect
          }

          return upstreamChanges ? value : 5;
        });

        effect(() => {
          upstream();
          runs += 1;
        });

        return dispose;
      });

      expect(runs).toBe(1);

      // The write must not surface the effect's own teardown as an error.
      expect(() => {
        setTick(1);
      }).not.toThrow();
      expect(runs).toBe(1);
    }
  });

  // A rerun begins by running the previous run's cleanups, which are user code
  // and may dispose the scope before the rerun ever starts.
  test('a memo whose own cleanup disposes its owner serves its cached value', () => {
    const [tick, setTick] = signal(0);
    let read!: () => number;

    root((dispose) => {
      read = memo(() => {
        const value = tick();
        onCleanup(() => {
          dispose(); // runs at the top of the next recompute
        });
        return value;
      });
      return dispose;
    });

    expect(read()).toBe(0);
    setTick(1);

    // The rerun is abandoned before it starts; the cached value stands.
    expect(read()).toBe(0);
  });

  test("a memo's cleanup that reads the memo gets its own run's value and starts no second run", () => {
    const [id, setId] = signal(0);
    const [tick, setTick] = signal(0);
    const runs: number[] = [];
    const seenByCleanup: number[] = [];
    const childRuns: string[] = [];
    let current!: () => number;

    current = memo(() => {
      const value = id();
      runs.push(value);

      onCleanup(() => {
        seenByCleanup.push(current());
      });

      effect(() => {
        childRuns.push(`${value}:${tick()}`);
      });

      return value;
    });

    expect(current()).toBe(0);
    setId(1);
    expect(current()).toBe(1);

    // One computation per change, and the cleanup saw the run it belongs to.
    expect(runs).toEqual([0, 1]);
    expect(seenByCleanup).toEqual([0]);

    // Only the current run's child effect is live.
    childRuns.length = 0;
    setTick(1);
    expect(childRuns).toEqual(['1:1']);
  });

  test('a memo whose cleanup throws fails that recompute and recovers on the next read', () => {
    const [value, setValue] = signal(0);

    const read = memo(() => {
      const current = value();

      onCleanup(() => {
        if (current === 0) {
          throw new Error('cleanup failed');
        }
      });

      return current;
    });

    expect(read()).toBe(0);
    setValue(1);

    expect(() => read()).toThrow('cleanup failed');
    expect(read()).toBe(1);
  });

  test('an effect whose own cleanup disposes its owner stops quietly', () => {
    const [tick, setTick] = signal(0);
    let runs = 0;

    root((dispose) => {
      effect(() => {
        tick();
        runs += 1;
        onCleanup(() => {
          dispose();
        });
      });
      return dispose;
    });

    expect(runs).toBe(1);

    // The write must not surface the effect's own teardown as an error.
    expect(() => {
      setTick(1);
    }).not.toThrow();
    expect(runs).toBe(1);
  });

  test('an effect that disposes its owner and returns a cleanup runs it once', () => {
    let cleanups = 0;
    let nestedCleanups = 0;

    expect(() => {
      root((dispose) => {
        effect(() => {
          dispose();
          return () => {
            cleanups += 1;
            onCleanup(() => {
              nestedCleanups += 1;
            });
          };
        });
        return dispose;
      });
    }).not.toThrow();

    // The scope was already gone, so the returned teardown cannot be
    // registered on it — it runs immediately instead of being dropped.
    expect(cleanups).toBe(1);
    expect(nestedCleanups).toBe(0);
  });

  // A function can be thenable, so the PromiseLike check reads `.then` off the
  // returned cleanup — and that read can be a user getter. This pins the
  // ordering: disposal must be re-checked AFTER that check, not captured
  // before it. Hoisting the check above assertSynchronousResult() would leave
  // the plain self-disposal test passing while this case throws.
  test('a cleanup whose .then getter disposes the owner still runs once', () => {
    let getterReads = 0;
    let cleanups = 0;

    expect(() => {
      root((dispose) => {
        effect(() => {
          const cleanup = () => {
            cleanups += 1;
          };

          Object.defineProperty(cleanup, 'then', {
            get() {
              getterReads += 1;
              dispose(); // the body did not dispose; this getter does
              return undefined; // not a function, so not PromiseLike
            },
          });

          return cleanup;
        });
        return dispose;
      });
    }).not.toThrow();

    expect(getterReads).toBe(1);
    expect(cleanups).toBe(1);
  });

  test('a returned cleanup with a real then() method is still rejected', () => {
    expect(() => {
      root((dispose) => {
        effect(() => {
          const cleanup = () => undefined;
          Object.defineProperty(cleanup, 'then', {
            value: () => undefined, // a real then method -> genuinely PromiseLike
          });
          return cleanup;
        });
        return dispose;
      });
    }).toThrow('must be synchronous');
  });

  test('onCleanup outside any owner is a silent no-op by contract', () => {
    let calls = 0;

    // No root/effect/enhance scope is active here. The registration is
    // deliberately dropped without throwing or logging, in every build; see
    // docs/api.md § onCleanup.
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

  test('memo cleanup does not inherit a dirty consuming effect context', () => {
    const [memoSource, setMemoSource] = signal(0);
    const [directSource, setDirectSource] = signal(0);
    const [cleanupOnly, setCleanupOnly] = signal(0);
    let effectRuns = 0;
    let memoCleanups = 0;
    let nestedCleanups = 0;

    const disposeRoot = root((dispose) => {
      const derived = memo(() => {
        const value = memoSource();

        onCleanup(() => {
          cleanupOnly();
          memoCleanups += 1;
          onCleanup(() => {
            nestedCleanups += 1;
          });
        });

        return value;
      });

      effect(() => {
        directSource();
        derived();
        effectRuns += 1;
      });

      return dispose;
    });

    batch(() => {
      setMemoSource(1);
      setDirectSource(1);
    });

    expect(effectRuns).toBe(2);
    expect(memoCleanups).toBe(1);

    setCleanupOnly(1);
    expect(effectRuns).toBe(2);

    disposeRoot();
    expect(memoCleanups).toBe(2);
    expect(nestedCleanups).toBe(0);
  });

  test('a disposer called inside an effect runs cleanup in a neutral context', () => {
    const [disposeNow, setDisposeNow] = signal(false);
    const [cleanupOnly, setCleanupOnly] = signal(0);
    let cleanupCalls = 0;
    let nestedCleanups = 0;
    let effectRuns = 0;

    const disposeChild = root((dispose) => {
      onCleanup(() => {
        cleanupOnly();
        cleanupCalls += 1;
        onCleanup(() => {
          nestedCleanups += 1;
        });
      });
      return dispose;
    });

    const stop = effect(() => {
      effectRuns += 1;
      if (disposeNow()) {
        disposeChild();
      }
    });

    setDisposeNow(true);
    expect(cleanupCalls).toBe(1);
    expect(effectRuns).toBe(2);

    setCleanupOnly(1);
    expect(effectRuns).toBe(2);

    stop();
    expect(nestedCleanups).toBe(0);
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

  test('an effect whose body throws on a later run stays disposed', () => {
    const [name, setName] = signal<string | null>('Ada');
    const seen: string[] = [];

    effect(() => {
      const current = name();

      if (current === null) {
        throw new Error('no name');
      }

      seen.push(current);
    });

    expect(() => setName(null)).toThrow('no name');

    setName('Grace');
    expect(seen).toEqual(['Ada']);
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

  test('untrack restores tracking after it returns or throws', () => {
    const [ignored, setIgnored] = signal(0);
    const [afterReturn, setAfterReturn] = signal(0);
    const [afterThrow, setAfterThrow] = signal(0);
    let runs = 0;

    const stop = effect(() => {
      runs += 1;
      untrack(() => ignored());
      afterReturn();

      try {
        untrack(() => {
          throw new Error('untracked failure');
        });
      } catch {
        // Swallowed: only the tracking state after the throw matters here.
      }

      afterThrow();
    });

    setIgnored(1); // read inside untrack: the effect does not rerun
    expect(runs).toBe(1);

    setAfterReturn(1); // read after untrack returned: the effect reruns
    expect(runs).toBe(2);

    setAfterThrow(1); // read after untrack threw: the effect reruns
    expect(runs).toBe(3);

    stop();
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

  test('every cleanup registered in one effect run fires on disposal', () => {
    const calls: string[] = [];

    const dispose = effect(() => {
      onCleanup(() => {
        calls.push('first');
      });
      onCleanup(() => {
        calls.push('second');
      });
    });

    dispose();

    // Teardown is LIFO: the last registration unwinds first.
    expect(calls).toEqual(['second', 'first']);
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

  test('an effect rerun disposes the effects and roots its previous run created', () => {
    const [mode, setMode] = signal(0);
    const [count, setCount] = signal(0);
    const innerRuns: number[] = [];
    const rootCleanups: number[] = [];

    const stop = effect(() => {
      const run = mode();

      effect(() => {
        innerRuns.push(count());
      });

      root(() => {
        onCleanup(() => {
          rootCleanups.push(run);
        });
      });
    });

    setMode(1); // the outer effect reruns: run 0's effect and root are disposed
    setMode(2);
    expect(rootCleanups).toEqual([0, 1]);

    innerRuns.length = 0;
    setCount(1); // only the effect from the latest run is still alive
    expect(innerRuns).toEqual([1]);

    stop();
    expect(rootCleanups).toEqual([0, 1, 2]);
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

  test('a cleanup that disposes an enclosing root still unwinds in LIFO order', () => {
    const calls: string[] = [];
    const [title, setTitle] = signal('Inbox');
    let closeTab!: () => void;

    root((closeWindow) => {
      onCleanup(() => {
        calls.push('window cleanup');
      });

      root((dispose) => {
        closeTab = dispose;

        onCleanup(() => {
          calls.push('tab cleanup');
        });

        root(() => {
          onCleanup(() => {
            calls.push('pane cleanup');
          });

          effect(() => {
            calls.push(`render ${title()}`);
            onCleanup(() => {
              calls.push('render cleanup');
            });
          });

          effect(() => {
            onCleanup(() => {
              closeWindow(); // the last tab closes its window, mid-teardown
              setTitle('Sent'); // nothing is left to hear this write
            });
          });
        });
      });
    });

    closeTab();

    // The window finishes tearing down the tab, pane included, before its own
    // cleanup runs.
    expect(calls).toEqual([
      'render Inbox',
      'render cleanup',
      'pane cleanup',
      'tab cleanup',
      'window cleanup',
    ]);
  });

  test('calling dispose() again from inside the teardown changes nothing', () => {
    const calls: string[] = [];
    let dispose!: () => void;

    root((d) => {
      dispose = d;

      onCleanup(() => {
        calls.push('older cleanup');
        throw new Error('older cleanup failed');
      });

      onCleanup(() => {
        calls.push('newer cleanup start');
        dispose(); // already tearing down: does nothing
        calls.push('newer cleanup end');
      });

      effect(() => {
        onCleanup(() => {
          calls.push('child cleanup start');
          dispose();
          calls.push('child cleanup end');
        });
      });
    });

    // Each cleanup still runs whole, in LIFO order, and the older cleanup's
    // error still reaches the outer call.
    expect(dispose).toThrow('older cleanup failed');
    expect(calls).toEqual([
      'child cleanup start',
      'child cleanup end',
      'newer cleanup start',
      'newer cleanup end',
      'older cleanup',
    ]);
  });

  test('a root created inside an effect does not subscribe it to reads in its callback', () => {
    const [count, setCount] = signal(0);
    let outerRuns = 0;
    let innerRuns = 0;

    const stop = effect(() => {
      outerRuns += 1;

      root(() => {
        count(); // a direct read in the root callback

        effect(() => {
          innerRuns += 1;
          count(); // work owned by the root still tracks
        });
      });
    });

    setCount(1);

    expect(outerRuns).toBe(1);
    expect(innerRuns).toBe(2);

    stop();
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

  test('initial effects preserve their error when draining queued effects also fails', () => {
    const [source, setSource] = signal(0);
    const [dependency, setDependency] = signal(0);
    let initialRuns = 0;
    let queuedRuns = 0;

    effect(() => {
      if (source() > 0) {
        queuedRuns += 1;
        throw new Error('secondary');
      }
    });

    expect(() => {
      effect(() => {
        dependency();
        initialRuns += 1;
        setSource(1);
        throw new Error('primary');
      });
    }).toThrow('primary');

    expect(queuedRuns).toBe(1);

    setDependency(1);
    expect(initialRuns).toBe(1);
  });

  test('successful memos stay committed when their queued effect flush fails', () => {
    const [source, setSource] = signal(0);
    let memoRuns = 0;

    effect(() => {
      if (source() > 0) {
        throw new Error('downstream');
      }
    });

    const value = memo(() => {
      memoRuns += 1;
      setSource(1);
      return 42;
    });

    expect(() => value()).toThrow('downstream');
    expect(value()).toBe(42);
    expect(memoRuns).toBe(1);
  });

  test('failed memos preserve their error when draining queued effects also fails', () => {
    const [source, setSource] = signal(0);
    let queuedRuns = 0;

    effect(() => {
      if (source() > 0) {
        queuedRuns += 1;
        throw new Error('secondary');
      }
    });

    const value = memo(() => {
      setSource(1);
      throw new Error('primary');
    });

    expect(() => value()).toThrow('primary');
    expect(queuedRuns).toBe(1);
  });

  test('a top-level read finishes its dependency check before flushing the effects a memo write queued', () => {
    const [source, setSource] = signal(0);
    const [flag, setFlag] = signal(0);
    const runs = { middle: 0, last: 0 };
    const cleanups = { middle: 0, last: 0 };

    // Writes a signal while it computes, which queues the effect below.
    const first = memo(() => {
      const value = source();
      setFlag(value);
      return value;
    });
    const middle = memo(() => {
      runs.middle += 1;
      onCleanup(() => {
        cleanups.middle += 1;
      });
      return first() + 1;
    });
    const last = memo(() => {
      runs.last += 1;
      onCleanup(() => {
        cleanups.last += 1;
      });
      return middle() + 1;
    });
    const seen: number[] = [];

    // Not subscribed to the chain yet, so `last` is still `check` when the
    // top-level read below starts.
    effect(() => {
      if (flag() > 0) {
        seen.push(last());
      }
    });

    expect(last()).toBe(2);
    setSource(1);

    expect(last()).toBe(3);
    expect(seen).toEqual([3]);
    // Each memo ran once for the first read and once for the update.
    expect(runs).toEqual({ middle: 2, last: 2 });
    expect(cleanups).toEqual({ middle: 1, last: 1 });
  });

  test('an effect error during a top-level read leaves an unchanged memo clean', () => {
    const [source, setSource] = signal(0);
    const [flag, setFlag] = signal(0);
    let runs = 0;
    const upstream = memo(() => {
      setFlag(source());
      return 'same';
    });
    const value = memo(() => {
      runs += 1;
      return `${upstream()}!`;
    });

    expect(value()).toBe('same!');
    effect(() => {
      if (flag() === 1) {
        throw new Error('downstream');
      }
    });

    setSource(1);
    // Checking `value` recomputes `upstream`, whose write wakes the effect.
    expect(() => value()).toThrow('downstream');
    expect(value()).toBe('same!');
    expect(runs).toBe(1);
  });

  test('a reader that caught a memo error reruns when the memo recovers to its old value', () => {
    const [raw, setRaw] = signal('42');
    const [label, setLabel] = signal('a');
    const parsed = memo(() => {
      const value = Number(raw());
      if (Number.isNaN(value)) {
        throw new Error('parse error');
      }
      return value;
    });
    const seen: string[] = [];

    effect(() => {
      let value: unknown;
      try {
        value = parsed();
      } catch {
        value = 'error';
      }
      seen.push(`${label()}:${value}`);
    });
    // The label write reruns the effect in full, so its own try/catch sees the
    // error instead of its dependency check.
    batch(() => {
      setLabel('b');
      setRaw('bad');
    });
    const fallback = memo(() => {
      try {
        return parsed();
      } catch {
        return 'fallback';
      }
    });
    expect(fallback()).toBe('fallback');

    setRaw('42');
    expect(seen).toEqual(['a:42', 'b:error', 'b:42']);
    expect(fallback()).toBe(42);

    // Once recovered, an equal value is unchanged again.
    setRaw('42.0');
    expect(seen).toHaveLength(3);
  });

  test('a memo whose dependency check failed counts its recovery as a change', () => {
    const [raw, setRaw] = signal('42');
    const parsed = memo(() => {
      const value = Number(raw());
      if (Number.isNaN(value)) {
        throw new Error('parse error');
      }
      return value;
    });
    const doubled = memo(() => parsed() * 2);

    expect(doubled()).toBe(84);
    setRaw('bad');
    // Reading `doubled` rethrows the error from its dependency check, so
    // `doubled` itself never recomputes.
    const fallback = memo(() => {
      try {
        return doubled();
      } catch {
        return 'fallback';
      }
    });
    expect(fallback()).toBe('fallback');

    setRaw('42');
    expect(fallback()).toBe(84);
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

  test('pending effects run in creation order, not notification order', () => {
    const [source, setSource] = signal(0);
    const [other, setOther] = signal(0);
    const calls: string[] = [];

    effect(() => {
      other();
      source();
      calls.push('older');
    });

    effect(() => {
      source();
      calls.push('younger');
    });

    // Rerunning the older effect alone re-tracks its sources, which moves it
    // behind the younger effect among `source`'s subscribers.
    setOther(1);
    calls.length = 0;

    setSource(1);

    expect(calls).toEqual(['older', 'younger']);
  });

  test('an effect disposed by an older effect in the same flush never runs', () => {
    const [user, setUser] = signal<{ name: string } | null>({ name: 'Ada' });
    const [tick, setTick] = signal(0);
    const observed: (string | null)[] = [];
    let disposeGuarded: (() => void) | undefined;

    // The guard is older than the work it disposes, the way a region's
    // controlling effect is older than every branch it renders.
    effect(() => {
      tick();

      if (user() === null) {
        disposeGuarded?.();
        disposeGuarded = undefined;
      }
    });

    disposeGuarded = root((dispose) => {
      effect(() => {
        observed.push(user()?.name ?? null);
      });

      return dispose;
    });

    setTick(1);
    setUser(null);

    expect(observed).toEqual(['Ada']);
  });

  test('effects notified in reverse creation order still run oldest first', () => {
    const sources = Array.from({ length: 50 }, () => signal(0));
    const calls: number[] = [];

    sources.forEach(([read], index) => {
      effect(() => {
        read();
        calls.push(index);
      });
    });

    calls.length = 0;

    // Reversing a list updates its rows' indexes in this order.
    batch(() => {
      for (let index = sources.length - 1; index >= 0; index -= 1) {
        const [, write] = sources[index] as (typeof sources)[number];
        write(1);
      }
    });

    expect(calls).toEqual(sources.map((_, index) => index));
  });

  test('an older effect queued mid-flush runs before younger effects already waiting', () => {
    const [trigger, setTrigger] = signal(0);
    const [derived, setDerived] = signal(0);
    const calls: string[] = [];

    effect(() => {
      derived();
      calls.push('oldest');
    });

    effect(() => {
      if (trigger() > 0) {
        setDerived(trigger());
      }

      calls.push('writer');
    });

    effect(() => {
      trigger();
      calls.push('youngest');
    });

    calls.length = 0;
    setTrigger(1);

    expect(calls).toEqual(['writer', 'oldest', 'youngest']);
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

  test('batch propagates a failing effect from its final flush and keeps the write', () => {
    const [count, setCount] = signal(0);
    let effectRuns = 0;

    effect(() => {
      effectRuns += 1;

      if (count() > 0) {
        throw new Error('effect failed');
      }
    });

    // The batch body itself succeeds, so the only error comes from the flush
    // that runs as the outermost batch exits. Swallowing it there would let
    // batch() return normally and lose the failure entirely; the sibling test
    // below only covers the case where the body throws too, which takes the
    // opposite branch of the same capture.
    expect(() => {
      batch(() => {
        setCount(1);
      });
    }).toThrow('effect failed');

    // The write commits before dependent effects flush, so the propagated
    // error does not roll it back.
    expect(count()).toBe(1);
    expect(effectRuns).toBe(2);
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

  // Effect twin of "memos drop dependencies from the branch they no longer
  // take": the conditional effect must stop reacting to `source` once another
  // effect switches it to its other branch mid-flush.
  test('effects drop dependencies from the branch they no longer take', () => {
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

  test("reading a dependent memo from a memo's cleanup is circular", () => {
    const [value, setValue] = signal(0);
    let derived!: () => number;

    const source = memo(() => {
      const current = value();

      onCleanup(() => {
        derived();
      });

      return current;
    });

    derived = memo(() => source() * 10);

    expect(derived()).toBe(0);
    setValue(1);

    // derived needs the value source is about to compute, so the cleanups
    // that run first cannot have it.
    expect(() => derived()).toThrow('Circular reactive update detected.');
  });

  test("a memo first computed from a memo's cleanup cannot read that memo, and nothing stays stale", () => {
    const [n, setN] = signal(0);
    let twice!: () => number;

    const source = memo(() => {
      const value = n();

      if (value === 0) {
        onCleanup(() => {
          twice();
        });
      }

      return value;
    });

    twice = memo(() => source() * 2);

    expect(source()).toBe(0);
    setN(1);
    expect(() => source()).toThrow('Circular reactive update detected.');

    expect([source(), twice()]).toEqual([1, 2]);
    setN(2);
    expect([source(), twice()]).toEqual([2, 4]);
  });

  test("a memo recomputed from a memo's cleanup for another change cannot read that memo, and nothing stays stale", () => {
    const [count, setCount] = signal(0);
    const [extra, setExtra] = signal(0);
    let total!: () => number;

    const source = memo(() => {
      const value = count();

      if (value === 0) {
        onCleanup(() => {
          total();
        });
      }

      return value;
    });

    total = memo(() => source() + extra());

    expect(total()).toBe(0);

    // extra leaves total dirty on its own, so the cleanup recomputes it.
    batch(() => {
      setExtra(10);
      setCount(1);
    });
    expect(() => source()).toThrow('Circular reactive update detected.');

    expect([source(), total()]).toEqual([1, 11]);
    setCount(2);
    expect([source(), total()]).toEqual([2, 12]);
  });

  test('a memo writing a signal it depends on throws, and the write still commits', () => {
    const [value, setValue] = signal(0);
    const direct = memo(() => {
      const current = value();

      if (current === 0) {
        setValue(1);
      }

      return current;
    });

    expect(() => direct()).toThrow('Circular reactive update detected.');
    expect(value()).toBe(1);

    // The same write, reaching the running memo through another memo.
    const [count, setCount] = signal(0);
    const middle = memo(() => count());
    const outer = memo(() => {
      const current = middle();

      if (current === 0) {
        setCount(1);
      }

      return current;
    });

    expect(() => outer()).toThrow('Circular reactive update detected.');
    expect(count()).toBe(1);
  });

  test('after a caught circular write, sibling memos and effects see the new value', () => {
    const [value, setValue] = signal(0);
    const middle = memo(() => value());
    middle(); // subscribes to value before the siblings below

    const sibling = memo(() => value() * 10);
    const seenThroughMemo: number[] = [];
    effect(() => {
      seenThroughMemo.push(sibling());
    });
    const seenDirectly: number[] = [];
    effect(() => {
      seenDirectly.push(value());
    });

    let wrote = false;
    const looping = memo(() => {
      const current = middle();

      if (!wrote) {
        wrote = true;
        setValue(current + 1); // reaches looping through middle first
      }

      return current;
    });

    expect(() => looping()).toThrow('Circular reactive update detected.');
    expect(value()).toBe(1);
    expect(sibling()).toBe(10);
    expect(seenThroughMemo).toEqual([0, 10]);
    expect(seenDirectly).toEqual([0, 1]);
  });

  test('a circular write still marks memos that subscribed after the running one', () => {
    const [value, setValue] = signal(0);
    const later = memo(() => value() * 10);

    let wrote = false;
    const looping = memo(() => {
      const current = value();
      later(); // subscribes to value after looping did

      if (!wrote) {
        wrote = true;
        setValue(current + 1);
      }

      return current;
    });

    expect(() => looping()).toThrow('Circular reactive update detected.');
    expect(later()).toBe(10);
  });

  test('self-triggering effects stop at the update-depth limit', () => {
    const [count, setCount] = signal(0);
    let runs = 0;

    expect(() => {
      effect(() => {
        runs += 1;
        setCount(count() + 1);
      });
    }).toThrow('Reactive update depth exceeded.');

    // The initial run, then the 1,000 reruns one flush allows a cycle: it is
    // stopped on its first run past the limit, not somewhere beyond it.
    expect(runs).toBe(1_001);
  });

  test('an effect writing a memo source skips rerunning when the memo output stays equal', () => {
    const [count, setCount] = signal(0);
    const isEven = memo(() => count() % 2 === 0);
    let runs = 0;

    const stop = effect(() => {
      runs += 1;

      if (isEven()) {
        setCount((current) => current + 2);
      }
    });

    // The self-write keeps parity equal, so the follow-up check validates the
    // memo without rerunning the effect or hitting the depth guard.
    expect(count()).toBe(2);
    expect(isEven()).toBe(true);
    expect(runs).toBe(1);

    setCount(3);
    expect(isEven()).toBe(false);
    expect(runs).toBe(2);

    setCount(4);
    expect(count()).toBe(6);
    expect(isEven()).toBe(true);
    expect(runs).toBe(3);

    stop();
  });

  test('an effect writing a memo source reruns only while the memo output changes', () => {
    const [count, setCount] = signal(0);
    const capped = memo(() => Math.min(count(), 2));
    const seen: number[] = [];

    const stop = effect(() => {
      seen.push(capped());
      setCount((current) => (current < 3 ? current + 1 : current));
    });

    // Writes 0 -> 1 -> 2 change capped() and trigger reruns; the final write
    // 2 -> 3 leaves capped() at 2 and must not schedule a fourth run.
    expect(count()).toBe(3);
    expect(seen).toEqual([0, 1, 2]);

    stop();
  });

  test('an effect that reads a memo again after writing its source still reruns while the memo output changes', () => {
    const [count, setCount] = signal(0);
    const capped = memo(() => Math.min(count(), 2));
    const seen: number[] = [];

    const stop = effect(() => {
      seen.push(capped());
      setCount((current) => (current < 3 ? current + 1 : current));
      // This read already sees the new value, but the run used the old one
      // above, so it must run again.
      capped();
    });

    expect(count()).toBe(3);
    expect(seen).toEqual([0, 1, 2]);

    stop();
  });

  test('an effect that reads a memo again after writing its source still skips rerunning when the memo output stays equal', () => {
    const [count, setCount] = signal(0);
    const isEven = memo(() => count() % 2 === 0);
    let runs = 0;

    const stop = effect(() => {
      runs += 1;

      if (isEven()) {
        setCount((current) => current + 2);
      }

      isEven();
    });

    expect(count()).toBe(2);
    expect(runs).toBe(1);

    stop();
  });

  // Checking a memo or effect recomputes its memo sources in read order. One of
  // those recomputes can write a source that was already found unchanged: a
  // cleanup can write a signal read earlier (direct), or a body can write the
  // input of a memo read earlier (indirect). The writers below keep returning
  // the same value, so only a recheck after the write finds the change.
  function writesDuringCheck() {
    const [trigger, setTrigger] = signal(0);
    const [first, setFirst] = signal(0);
    const cleanupWriter = memo(() => {
      trigger();
      onCleanup(() => {
        setFirst(1); // runs at the top of the next recompute
      });
      return 'same';
    });

    const [base, setBase] = signal(0);
    const scaled = memo(() => base() * 10);
    const bodyWriter = memo(() => {
      if (trigger() > 0) {
        setBase(1);
      }
      return 'same';
    });

    return {
      direct: () => `${first()}:${cleanupWriter()}`,
      indirect: () => `${scaled()}:${bodyWriter()}`,
      setTrigger,
    };
  }

  test('a memo stays current when checking it writes a source it read earlier', () => {
    const graph = writesDuringCheck();
    const direct = memo(graph.direct);
    const indirect = memo(graph.indirect);

    expect(direct()).toBe('0:same');
    expect(indirect()).toBe('0:same');

    graph.setTrigger(1);

    expect(direct()).toBe('1:same');
    expect(indirect()).toBe('10:same');
  });

  test('an effect reruns when checking it writes a source it read earlier', () => {
    const graph = writesDuringCheck();
    const direct: string[] = [];
    const indirect: string[] = [];

    const stopDirect = effect(() => {
      direct.push(graph.direct());
    });
    const stopIndirect = effect(() => {
      indirect.push(graph.indirect());
    });

    graph.setTrigger(1);

    expect(direct).toEqual(['0:same', '1:same']);
    expect(indirect).toEqual(['0:same', '10:same']);

    stopDirect();
    stopIndirect();
  });

  // A memo body that a check recomputes can write a source of the memo being
  // checked, then read a memo that depends on it. That read recomputes the
  // checked memo mid-check, through the branch the write selected. `field`
  // starts a fresh editable signal whenever its input changes, as a form field
  // does, and `value` reads that signal. Read `field` at the top level: an
  // effect reading `value` would validate the chain in another order.
  function nestedReadDuringCheck(afterRead: 'nothing' | 'write' | 'throw') {
    const [editing, setEditing] = signal(false);
    const [revision, setRevision] = signal(0);
    const [draft, setDraft] = signal('draft');
    let fieldRuns = 0;
    // Assigned below; read only once setRevision(1) runs.
    let value = (): string => '';

    const published = memo(() => {
      const current = revision();

      if (current === 1) {
        setEditing(true);
        untrack(value);

        if (afterRead === 'write') {
          setDraft('newer draft');
        } else if (afterRead === 'throw') {
          throw new Error('old branch failed');
        }
      }

      return String(current);
    });
    const field = memo(() => {
      fieldRuns += 1;
      return signal(editing() ? draft() : published());
    });
    value = memo(() => field()[0]());

    return { field, fieldRuns: () => fieldRuns, setRevision, value };
  }

  test('a memo that a nested read recomputed during its check keeps that value for its readers', () => {
    const graph = nestedReadDuringCheck('nothing');

    expect(graph.value()).toBe('0');

    graph.setRevision(1);
    const [read, write] = graph.field();
    write('edited');

    // A second computation would hand out a signal `value` never subscribed to.
    expect(read()).toBe('edited');
    expect(graph.value()).toBe('edited');
    expect(graph.fieldRuns()).toBe(2);
  });

  test('a memo that a nested read recomputed during its check still recomputes after a later write', () => {
    const graph = nestedReadDuringCheck('write');

    expect(graph.value()).toBe('0');

    graph.setRevision(1);
    const [read, write] = graph.field();

    // The draft write after the nested read marks `field` again.
    expect(read()).toBe('newer draft');
    expect(graph.fieldRuns()).toBe(3);

    write('edited');

    expect(graph.value()).toBe('edited');
  });

  test('a memo that a nested read recomputed during its check keeps that value when the old branch then throws', () => {
    const graph = nestedReadDuringCheck('throw');

    expect(graph.value()).toBe('0');

    graph.setRevision(1);

    // The error still reaches the read that ran the check.
    expect(() => graph.field()).toThrow('old branch failed');

    const [read, write] = graph.field();
    write('edited');

    expect(read()).toBe('edited');
    expect(graph.value()).toBe('edited');
    expect(graph.fieldRuns()).toBe(2);
  });

  test('a memo that a nested read recomputed during its check keeps that value when another memo chooses its branch', () => {
    const [editing, setEditing] = signal(false);
    const [revision, setRevision] = signal(0);
    let fieldRuns = 0;
    // Assigned below; read only once setRevision(1) runs.
    let value = (): string => '';

    const published = memo(() => {
      const current = revision();

      if (current === 1) {
        setEditing(true);
        untrack(value);
      }

      return String(current);
    });
    // The nested read recomputes this memo first, so the new field run reads
    // it at a newer version than the check recorded.
    const initial = memo(() => (editing() ? 'draft' : published()));
    const field = memo(() => {
      fieldRuns += 1;
      return signal(initial());
    });
    value = memo(() => field()[0]());

    expect(value()).toBe('0');

    setRevision(1);
    const [read, write] = field();
    write('edited');

    expect(read()).toBe('edited');
    expect(value()).toBe('edited');
    expect(fieldRuns).toBe(2);
  });

  // The nested read fails this time, and the old branch catches its error.
  function failedNestedRead(failOnce: boolean) {
    const [editing, setEditing] = signal(false);
    const [revision, setRevision] = signal(0);
    const [draft, setDraft] = signal(failOnce ? '42' : 'not json');
    let attempts = 0;
    // Assigned below; read only once setRevision(1) runs.
    let field = (): number => 0;

    const published = memo(() => {
      const current = revision();

      if (current === 1) {
        setEditing(true);

        try {
          untrack(field);
        } catch {
          // The old branch carries on without the field.
        }
      }

      return current;
    });
    field = memo(() => {
      if (!editing()) {
        return published();
      }

      const input = draft();
      attempts += 1;

      if (failOnce && attempts === 1) {
        throw new Error('one-time failure');
      }

      return JSON.parse(input) as number;
    });

    return { field, setDraft, setRevision };
  }

  test('a memo whose nested run failed during its check is not served stale', () => {
    const graph = failedNestedRead(false);

    expect(graph.field()).toBe(0);

    graph.setRevision(1);

    expect(() => graph.field()).toThrow(SyntaxError);
    expect(() => graph.field()).toThrow(SyntaxError);

    graph.setDraft('99');

    expect(graph.field()).toBe(99);
  });

  test('a memo whose nested run failed once during its check computes again on that read', () => {
    const graph = failedNestedRead(true);

    expect(graph.field()).toBe(0);

    graph.setRevision(1);

    expect(graph.field()).toBe(42);
  });

  // The same switch with a derived draft. Mid-check, the code edits the field
  // the nested read returned, then changes the raw draft.
  function derivedDraftDuringCheck(nextRaw: string) {
    const [editing, setEditing] = signal(false);
    const [revision, setRevision] = signal(0);
    const [raw, setRaw] = signal('draft');
    const draft = memo(() => raw().trim());
    let fieldRuns = 0;

    const published = memo(() => {
      const current = revision();

      if (current === 1) {
        setEditing(true);
        untrack(field)[1]('typed');
        setRaw(nextRaw);
      }

      return String(current);
    });
    const field = memo(() => {
      fieldRuns += 1;
      return signal(editing() ? draft() : published());
    });
    const value = memo(() => field()[0]());

    return { field, fieldRuns: () => fieldRuns, setRevision, value };
  }

  test('a memo that a nested read recomputed during its check keeps that value when a derived input recomputes equal', () => {
    const graph = derivedDraftDuringCheck('draft ');

    expect(graph.value()).toBe('0');

    graph.setRevision(1);
    const [read, write] = graph.field();

    // The trimmed draft did not change, so the edit made mid-check stays.
    expect(read()).toBe('typed');
    expect(graph.fieldRuns()).toBe(2);

    write('edited');

    expect(graph.value()).toBe('edited');
  });

  test('a memo that a nested read recomputed during its check still recomputes when a derived input changes', () => {
    const graph = derivedDraftDuringCheck('new draft');

    expect(graph.value()).toBe('0');

    graph.setRevision(1);
    const [read, write] = graph.field();

    expect(read()).toBe('new draft');
    expect(graph.fieldRuns()).toBe(3);

    write('edited');

    expect(graph.value()).toBe('edited');
  });

  test("memos that keep writing each other's sources fail instead of hanging", () => {
    const [a, setA] = signal(0);
    const [b, setB] = signal(0);
    const [enabled, setEnabled] = signal(false);
    // Caps the writes, so a check with no pass limit ends with a failed
    // assertion here rather than a test run that never finishes.
    let writes = 0;
    const left = memo(() => {
      b();
      if (enabled() && writes++ < 5_000) {
        setA((current) => current + 1);
      }
      return 'left';
    });
    const right = memo(() => {
      a();
      if (enabled() && writes++ < 5_000) {
        setB((current) => current + 1);
      }
      return 'right';
    });
    const both = memo(() => `${left()}:${right()}`);

    expect(both()).toBe('left:right');

    setEnabled(true);

    expect(() => both()).toThrow('Reactive update depth exceeded.');
  });

  test('branches that keep recomputing a memo during its own check fail instead of hanging', () => {
    const [side, setSide] = signal(true);
    const [a, setA] = signal(0);
    const [b, setB] = signal(0);
    // Caps the switches, so a check that never counts them ends with a failed
    // assertion here rather than a test run that never finishes.
    let switches = 0;
    // Assigned below; read only once setA(1) runs.
    let field = (): number => 0;

    // Each branch, validated as the field's source, switches the field to the
    // other branch, reads it, then changes that branch's input.
    const branch = (
      read: () => number,
      otherSide: boolean,
      writeOther: (next: number) => void,
    ) =>
      memo(() => {
        const current = read();

        if (current && ++switches < 5_000) {
          setSide(otherSide);
          untrack(field);
          writeOther(current + 1);
        }

        return current;
      });
    const left = branch(a, false, setB);
    const right = branch(b, true, setA);
    field = memo(() => (side() ? left() : right()));

    expect(field()).toBe(0);

    setA(1);

    expect(() => field()).toThrow('Reactive update depth exceeded.');
    expect(switches).toBeLessThan(5_000);
  });

  test('an update-depth failure disposes a later-looping effect permanently', () => {
    const [enabled, setEnabled] = signal(false);
    const [count, setCount] = signal(0);
    let loopingRuns = 0;
    let bystanderRuns = 0;

    effect(() => {
      count();
      loopingRuns += 1;

      onCleanup(() => {
        // The cleanup active when the depth guard trips also throws. The
        // original depth error must remain the one reported to the caller.
        if (loopingRuns > 1_000) {
          throw new Error('loop cleanup failed');
        }
      });

      if (enabled()) {
        setCount((current) => current + 1);
      }
    });

    effect(() => {
      count();
      bystanderRuns += 1;
    });

    expect(loopingRuns).toBe(1);
    expect(() => setEnabled(true)).toThrow('Reactive update depth exceeded.');

    const runsAfterFailure = loopingRuns;
    const bystanderAfterFailure = bystanderRuns;

    // The offender has left the graph, while the other subscribers stay
    // healthy.
    expect(() => setCount((current) => current + 1)).not.toThrow();
    expect(loopingRuns).toBe(runsAfterFailure);
    expect(bystanderRuns).toBe(bystanderAfterFailure + 1);
  });

  test('an update-depth failure still runs the rest of the update, and memo readers stay live', () => {
    const [enabled, setEnabled] = signal(false);
    const [count, setCount] = signal(0);
    const [label, setLabel] = signal('a');
    const seen: string[] = [];

    effect(() => {
      count();

      if (enabled()) {
        setCount((current) => current + 1);
      }
    });

    // Younger than the loop, so it waits behind it in the update that loops.
    // It reads through a memo, which that update marks before the loop runs.
    const shown = memo(() => label().toUpperCase());

    effect(() => {
      seen.push(shown());
    });

    expect(() =>
      batch(() => {
        setEnabled(true);
        setLabel('b');
      }),
    ).toThrow('Reactive update depth exceeded.');

    // Only the looping effect leaves the update.
    expect(seen).toEqual(['A', 'B']);

    setLabel('c');

    expect(seen).toEqual(['A', 'B', 'C']);
  });

  test("a runaway effect's final cleanup still reaches memo readers", () => {
    const [enabled, setEnabled] = signal(false);
    const [count, setCount] = signal(0);
    const [status, setStatus] = signal('running');
    const seen: string[] = [];
    let loopingRuns = 0;

    effect(() => {
      count();
      loopingRuns += 1;

      onCleanup(() => {
        // Only the cleanup that runs when the guard disposes the loop.
        if (loopingRuns > 1_000) {
          setStatus('stopped');
        }
      });

      if (enabled()) {
        setCount((current) => current + 1);
      }
    });

    const shown = memo(() => status().toUpperCase());

    // Queued only by that cleanup's write, once the loop has been stopped.
    effect(() => {
      seen.push(shown());
    });

    expect(() => setEnabled(true)).toThrow('Reactive update depth exceeded.');
    expect(seen).toEqual(['RUNNING', 'STOPPED']);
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

  test('many effects writing one signal are not mistaken for a recursive update', () => {
    const writers = 1_500;
    const [trigger, setTrigger] = signal(0);
    const [total, setTotal] = signal(0);
    const seen: number[] = [];
    let writerRuns = 0;

    const dispose = root((disposeRoot) => {
      // Created first, so each write below reruns it ahead of the writers
      // still pending: once per writer, with no cycle anywhere.
      effect(() => {
        seen.push(total());
      });

      for (let index = 0; index < writers; index += 1) {
        effect(() => {
          if (trigger() > 0) {
            writerRuns += 1;
            setTotal((current) => current + 1);
          }
        });
      }

      return disposeRoot;
    });

    expect(() => setTrigger(1)).not.toThrow();
    expect(writerRuns).toBe(writers);
    expect(total()).toBe(writers);
    expect(seen.at(-1)).toBe(writers);

    // The reader stays subscribed after the wide flush.
    setTotal(-1);
    expect(seen.at(-1)).toBe(-1);

    dispose();
  });

  test('a long cascade of effects is not mistaken for a recursive update', () => {
    const length = 1_500;
    const links = Array.from({ length: length + 1 }, () => signal(0));
    const runs = Array.from({ length }, () => 0);

    const dispose = root((disposeRoot) => {
      // Each effect wakes the next: a chain longer than the run limit in
      // which every effect still runs only once per update.
      for (let index = 0; index < length; index += 1) {
        const [read] = links[index] as (typeof links)[number];
        const [, writeNext] = links[index + 1] as (typeof links)[number];

        effect(() => {
          const value = read();
          runs[index] = (runs[index] ?? 0) + 1;

          if (value > 0) {
            writeNext(value);
          }
        });
      }

      return disposeRoot;
    });

    const [, start] = links[0] as (typeof links)[number];
    const [end] = links[length] as (typeof links)[number];

    expect(() => start(1)).not.toThrow();
    expect(end()).toBe(1);
    expect(runs.every((count) => count === 2)).toBe(true);

    dispose();
  });

  test('the depth one update reached does not carry into the next', () => {
    const length = 1_500;
    const links = Array.from({ length: length + 1 }, () => signal(0));
    const [trigger, setTrigger] = signal(0);
    const [total, setTotal] = signal(0);
    let readerRuns = 0;

    const dispose = root((disposeRoot) => {
      effect(() => {
        total();
        readerRuns += 1;
      });

      for (let index = 0; index < length; index += 1) {
        const [read] = links[index] as (typeof links)[number];
        const [, writeNext] = links[index + 1] as (typeof links)[number];

        // Doubles as a link in a cascade and as one writer of a wide update.
        effect(() => {
          const value = read();

          if (value > 0) {
            writeNext(value);
          }

          if (trigger() > 0) {
            setTotal((current) => current + 1);
          }
        });
      }

      return disposeRoot;
    });

    const [, start] = links[0] as (typeof links)[number];

    // First a deep update, then a wide one. Each is within budget by itself;
    // the wide one would not be if it started from the depth the first left.
    expect(() => start(1)).not.toThrow();
    readerRuns = 0;

    expect(() => setTrigger(1)).not.toThrow();
    expect(readerRuns).toBe(length);
    expect(total()).toBe(length);

    dispose();
  });

  test('a long cycle that settles within the run limit is not cut off', () => {
    const size = 100;
    const laps = 150;
    const ring = Array.from({ length: size }, () => signal(0));
    let highest = 0;

    const dispose = root((disposeRoot) => {
      // A token travels round the ring until it has made every lap: a chain
      // of 15,000 effect runs in which no effect comes back 1,000 times.
      for (let index = 0; index < size; index += 1) {
        const [read] = ring[index] as (typeof ring)[number];
        const [, writeNext] = ring[(index + 1) % size] as (typeof ring)[number];

        effect(() => {
          const token = read();
          highest = Math.max(highest, token);

          if (token > 0 && token < size * laps) {
            writeNext(token + 1);
          }
        });
      }

      return disposeRoot;
    });

    const [, start] = ring[0] as (typeof ring)[number];

    expect(() => start(1)).not.toThrow();
    expect(highest).toBe(size * laps);

    dispose();
  });

  test('a cycle through a wide update is cut off within its budget', () => {
    const width = 2_000;
    const [tick, setTick] = signal(0);
    const [total, setTotal] = signal(0);
    const [echo, setEcho] = signal(0);
    let readerRuns = 0;

    const dispose = root((disposeRoot) => {
      // Older than the writers, so it reruns after each one of them.
      effect(() => {
        readerRuns += 1;
        setEcho(total());
      });

      for (let index = 0; index < width; index += 1) {
        effect(() => {
          if (tick() > 0) {
            setTotal((current) => current + 1);
          }
        });
      }

      // Youngest, so it runs once every writer has: it starts the next lap,
      // which makes this an update that never settles.
      effect(() => {
        if (echo() > 0) {
          setTick((current) => current + 1);
        }
      });

      return disposeRoot;
    });

    readerRuns = 0;

    expect(() => setTick(1)).toThrow('Reactive update depth exceeded.');

    // One lap alone reruns the reader past the run limit, and that is
    // tolerated. The cycle is what trips the guard: every lap lengthens the
    // chain, and runs × depth may not pass the limit squared. The reader is
    // never shallower than depth 2, so that bounds it at half of it.
    expect(readerRuns).toBeGreaterThan(1_000);
    expect(readerRuns).toBeLessThanOrEqual(500_000);

    dispose();
  });

  // A proxy for linear draining, not a measurement: it bans the two calls a
  // front-draining queue would plausibly use, shift() and splice(0, 1).
  test('wide flushes do not remove queue entries from the front', () => {
    const [source, setSource] = signal(0);
    const disposers = Array.from({ length: 32 }, () =>
      effect(() => {
        source();
      }),
    );
    const originalShift = Array.prototype.shift;
    const originalSplice = Array.prototype.splice;

    Array.prototype.shift = (): never => {
      throw new Error('front-removal makes a wide queue superlinear');
    };
    Array.prototype.splice = function (this: unknown[], ...args: unknown[]) {
      if (args[0] === 0 && args[1] === 1) {
        throw new Error('front-removal makes a wide queue superlinear');
      }

      return Reflect.apply(originalSplice, this, args);
    };

    try {
      expect(() => setSource(1)).not.toThrow();
    } finally {
      Array.prototype.shift = originalShift;
      Array.prototype.splice = originalSplice;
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
