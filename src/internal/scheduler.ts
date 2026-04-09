import type { Cleanup } from '../core/types.js';

// Schedules a task to run asynchronously on the microtask queue.
// Returns a cancel function — calling it before the microtask fires
// prevents the task from executing. This is used internally to defer
// island hydration while still allowing cancellation if the element
// is disposed before the task runs.
export function scheduleTask(task: () => void): Cleanup {
  let cancelled = false;

  queueMicrotask(() => {
    if (!cancelled) {
      task();
    }
  });

  return () => {
    cancelled = true;
  };
}
