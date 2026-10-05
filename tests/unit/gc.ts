// Shared by the unit project's retention probes. The project forks with
// --expose-gc (vitest.config.ts); without the flag `gc` is undefined, the
// probes skip, and the sentinel in cleanup-handle-retention.test.ts fails.
type GcGlobal = { gc?: () => void };

export const gc: (() => void) | undefined = (globalThis as GcGlobal).gc;

// Resolves true once `ref`'s target has been collected. Each attempt first
// yields a macrotask, so the job that created the WeakRef has finished (V8
// keeps recently referenced objects alive within a turn), then forces a
// collection.
export async function isCollected(ref: WeakRef<object>): Promise<boolean> {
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
