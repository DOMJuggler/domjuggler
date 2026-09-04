import type { Cleanup } from '../core/types.js';

// Best-effort error aggregation for teardown paths where every step must run
// even if one throws: run them all, keep the FIRST error, rethrow it at the end
// so callers still observe the failure. src/internal/owner.ts keeps its own
// accumulator-style variant of this on the hot dispose path.
//
// A boolean `caught` flag — not a `value !== undefined` check — separates "no
// error yet" from a captured `undefined`, so `throw undefined` still rethrows.
export interface ErrorSink {
  // Runs `step`, capturing the first error instead of letting it propagate.
  run: (step: () => void) => void;
  // Rethrows the first captured error, if any, and resets the sink.
  rethrow: () => void;
}

export function createErrorSink(): ErrorSink {
  let caught = false;
  let value: unknown;

  return {
    rethrow: () => {
      if (!caught) {
        return;
      }

      caught = false;
      const error = value;
      value = undefined;
      throw error;
    },
    run: (step) => {
      try {
        step();
      } catch (error) {
        if (!caught) {
          caught = true;
          value = error;
        }
      }
    },
  };
}

// Runs every step best-effort, skipping falsy entries, then rethrows the first
// error (if any). A convenience wrapper over createErrorSink for the common
// "tear down this list" shape.
export function runAll(steps: Array<Cleanup | undefined>): void {
  const sink = createErrorSink();

  for (const step of steps) {
    if (step) {
      sink.run(step);
    }
  }

  sink.rethrow();
}
