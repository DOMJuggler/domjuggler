// Shared ambient execution state lives below the graph, owner, and islands
// layers so teardown can clear both contexts without creating dependency
// cycles or pulling the full owner tree into the islands entry.
//
// Only graph.ts installs a non-null computation, and only owner.ts installs a
// non-null owner. The generic getters keep those concrete node types in their
// owning modules; the casts are safe as long as that installer invariant holds.
let activeComputation: object | null = null;
let activeOwner: object | null = null;

export function getActiveComputation<
  Computation extends object,
>(): Computation | null {
  return activeComputation as Computation | null;
}

export function getActiveOwner<Owner extends object>(): Owner | null {
  return activeOwner as Owner | null;
}

export function runWithComputation<Result>(
  computation: object | null,
  fn: () => Result,
): Result {
  const previousComputation = activeComputation;
  activeComputation = computation;

  try {
    return fn();
  } finally {
    activeComputation = previousComputation;
  }
}

export function runWithOwnerContext<Result>(
  owner: object | null,
  fn: () => Result,
): Result {
  const previousOwner = activeOwner;
  activeOwner = owner;

  try {
    return fn();
  } finally {
    activeOwner = previousOwner;
  }
}

export function runWithExecutionContext<Result>(
  computation: object | null,
  owner: object | null,
  fn: () => Result,
): Result {
  const previousComputation = activeComputation;
  const previousOwner = activeOwner;
  activeComputation = computation;
  activeOwner = owner;

  try {
    return fn();
  } finally {
    activeComputation = previousComputation;
    activeOwner = previousOwner;
  }
}

export function runInNeutralContext<Result>(fn: () => Result): Result {
  return runWithExecutionContext(null, null, fn);
}
