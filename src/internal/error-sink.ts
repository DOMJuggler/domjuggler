import type { Cleanup } from '../core/types.js';

// Best-effort error aggregation shared across teardown paths.
//
// One idea, reused wherever several teardown/cleanup steps must all run even if
// one throws: run every step, keep the FIRST error, and rethrow it once the
// rest have been attempted, so callers still observe the failure. This mirrors
// the best-effort owner cleanup model in src/internal/owner.ts, which keeps its
// own accumulator-style variant on the hot dispose path.
//
// A boolean `caught` flag — not a `value !== undefined` check — distinguishes
// "no error yet" from a captured `undefined`, so a step that does
// `throw undefined` still rethrows instead of being read as success.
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
