// Groups multiple signal writes so that dependent effects only run once,
// after all writes complete. Currently a passthrough — the batching
// optimisation will kick in once the reactive graph tracks dependencies.
export function batch<T>(fn: () => T): T {
  return fn();
}
