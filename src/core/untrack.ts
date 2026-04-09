// Executes `fn` without tracking any signal reads, so the surrounding
// effect/memo will not re-run when those signals change.
// Currently a passthrough — tracking will be suppressed once the reactive
// graph is fully implemented.
export function untrack<T>(fn: () => T): T {
  return fn();
}
