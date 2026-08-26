import type { Accessor, Cleanup, Setter } from '../core/types.js';
import {
  getActiveComputation,
  runWithComputation,
  runWithExecutionContext,
} from './execution-context.js';
import {
  addOwnerCleanup,
  addOwnerFinalizer,
  clearOwner,
  createOwner,
  disposeOwner,
  type Owner,
  runCleanup,
} from './owner.js';
import { assertSynchronousResult } from './utils.js';

type NodeState = 'clean' | 'check' | 'dirty' | 'running' | 'disposed';
type SourceNode<T = unknown> = SignalNode<T> | MemoNode<T>;
type ComputationNode = MemoNode<unknown> | EffectNode;

export interface SignalNode<T> {
  readonly kind: 'signal';
  readonly subscribers: Set<ComputationNode>;
  value: T;
  version: number;
}

export interface MemoNode<T> {
  // Nulled on disposal. A disposed memo still serves its cached value (public
  // behavior), so its accessor keeps the node reachable — but it can no longer
  // recompute, and holding the computation would pin everything that callback
  // closed over for as long as the accessor stays reachable.
  fn: (() => T) | null;
  readonly kind: 'memo';
  readonly owner: Owner;
  readonly sources: Map<SourceNode, number>;
  readonly subscribers: Set<ComputationNode>;
  hasValue: boolean;
  state: NodeState;
  value: T | undefined;
  version: number;
}

export interface EffectNode {
  readonly fn: () => unknown;
  readonly kind: 'effect';
  readonly owner: Owner;
  readonly sources: Map<SourceNode, number>;
  queued: boolean;
  state: NodeState;
}

const maxEffectRunsPerFlush = 1_000;

let batchDepth = 0;
let executionDepth = 0;
let flushing = false;
const effectQueue: EffectNode[] = [];

export function createSignal<T>(initial: T): [Accessor<T>, Setter<T>] {
  const node: SignalNode<T> = {
    kind: 'signal',
    subscribers: new Set(),
    value: initial,
    version: 0,
  };

  return [() => readSignal(node), (value) => writeSignal(node, value)];
}

export function createMemo<T>(fn: () => T): Accessor<T> {
  const owner = createOwner();
  const node: MemoNode<T> = {
    fn,
    hasValue: false,
    kind: 'memo',
    owner,
    sources: new Map(),
    state: 'dirty',
    subscribers: new Set(),
    value: undefined,
    version: 0,
  };

  addOwnerFinalizer(owner, () => {
    node.state = 'disposed';
    cleanupSources(node);
    node.subscribers.clear();
    // The cached value stays readable; the computation is released.
    node.fn = null;
  });

  return () => readMemo(node);
}

export function createEffect(fn: () => unknown): Cleanup {
  const owner = createOwner();
  const node: EffectNode = {
    fn,
    kind: 'effect',
    owner,
    queued: false,
    sources: new Map(),
    state: 'dirty',
  };

  addOwnerFinalizer(owner, () => {
    node.state = 'disposed';
    node.queued = false;
    cleanupSources(node);
  });

  runEffect(node);

  return disposerFor(owner);
}

// See root.ts: keeping this at module scope stops the returned stop handle from
// sharing a retained context with `node`/`fn`, which would pin the effect body
// for as long as the handle stays reachable.
function disposerFor(owner: Owner): Cleanup {
  return () => {
    disposeOwner(owner);
  };
}

export function runBatch<T>(fn: () => T): T {
  batchDepth += 1;

  let result: T | undefined;
  let firstError: unknown;
  let hasError = false;

  try {
    result = fn();
  } catch (error) {
    firstError = error;
    hasError = true;
  } finally {
    batchDepth -= 1;
  }

  if (batchDepth === 0 && executionDepth === 0) {
    try {
      // Even if the batch body throws, flush already-queued effects before
      // rethrowing so observers see the batch's completed writes.
      flushEffects();
    } catch (error) {
      if (!hasError) {
        firstError = error;
        hasError = true;
      }
    }
  }

  // A separate flag (not a firstError !== undefined check) so a thrown
  // `undefined` still rethrows instead of being read as "no error".
  if (hasError) {
    throw firstError;
  }

  return result as T;
}

export function runUntracked<T>(fn: () => T): T {
  return runWithComputation(null, fn);
}

function readSignal<T>(node: SignalNode<T>): T {
  trackSource(node);
  return node.value;
}

function writeSignal<T>(
  node: SignalNode<T>,
  value: T | ((current: T) => T),
): T {
  const next =
    typeof value === 'function'
      ? (value as (current: T) => T)(node.value)
      : value;

  if (Object.is(node.value, next)) {
    return node.value;
  }

  node.value = next;
  node.version += 1;
  markSubscribersDirty(node);
  flushIfNeeded();

  return node.value;
}

function isDisposed(node: ComputationNode): boolean {
  return node.state === 'disposed';
}

function readMemo<T>(node: MemoNode<T>): T {
  if (node.state === 'disposed') {
    if (!node.hasValue) {
      throw new Error('Cannot read a disposed memo.');
    }

    return node.value as T;
  }

  ensureMemo(node);

  // The computation may have disposed this memo mid-read (it can dispose its
  // own owner). Subscribing afterwards would attach the reading computation to
  // a node that can never notify it, and a retained accessor would then keep
  // that subscriber — and everything it captured — reachable. Read through a
  // helper because the early return above narrowed `node.state`, and TS cannot
  // see that ensureMemo() may have moved it. Signal reads keep their
  // unbranched path.
  if (!isDisposed(node)) {
    trackSource(node);
  }

  return node.value as T;
}

function ensureMemo<T>(node: MemoNode<T>): boolean {
  if (node.state === 'disposed') {
    return false;
  }

  if (node.state === 'running') {
    throw new Error('Circular reactive update detected.');
  }

  if (node.state === 'clean') {
    return false;
  }

  if (node.state === 'check') {
    const changed = hasSourceChanged(node);

    // Validating sources recomputes upstream memos, and one of those
    // computations may dispose the owner this memo shares with them. Bail out
    // before writing the state or recomputing: writing 'clean' would resurrect
    // a disposed memo (letting readMemo() subscribe a reader to it), and
    // recomputing would throw on the nulled `fn` instead of serving the cached
    // value this memo is contractually still allowed to return.
    if (isDisposed(node)) {
      return false;
    }

    if (!changed) {
      node.state = 'clean';
      return false;
    }
  }

  return recomputeMemo(node);
}

function recomputeMemo<T>(node: MemoNode<T>): boolean {
  const previousValue = node.value;
  const hadValue = node.hasValue;
  const compute = node.fn;
  let changed: boolean;

  // Disposal nulls `fn`, and ensureMemo() never routes a disposed memo here.
  // Fail closed if that invariant ever breaks: reporting "unchanged" would let
  // readMemo() hand back an uncomputed `undefined` as if it were a real value.
  if (!compute) {
    throw new Error('Cannot read a disposed memo.');
  }

  try {
    clearOwner(node.owner);

    // Those cleanups are user code and may dispose the owner this memo belongs
    // to. Stop before claiming 'running' or computing: the owner no longer
    // accepts owned work, so proceeding would throw out of an ordinary read
    // instead of serving the cached value a disposed memo still owes.
    if (isDisposed(node)) {
      return false;
    }

    cleanupSources(node);
    node.state = 'running';

    const nextValue = runComputation(node, node.owner, compute);
    changed = !hadValue || !Object.is(previousValue, nextValue);

    node.value = nextValue;
    node.hasValue = true;

    if (changed) {
      node.version += 1;
    }

    // A computation may dispose its own owner, which already moved this node
    // to 'disposed'. Only a still-running node becomes clean, mirroring
    // runEffect(); overwriting the state would resurrect a memo whose
    // finalizer has run, letting later reads re-subscribe to a dead source.
    if (node.state === 'running') {
      node.state = 'clean';
    }
  } catch (error) {
    cleanupSources(node);
    clearOwnerAfterError(node.owner);

    // Same reasoning on the failure path: a self-disposed memo stays disposed,
    // so a later read reports the disposed error instead of recomputing
    // against an owner that can no longer accept owned work.
    if (node.state !== 'disposed') {
      node.state = 'dirty';
    }

    try {
      flushIfNeeded();
    } catch {
      // Preserve the original computation error over a secondary effect error.
    }
    throw error;
  }

  // This can flush only for a top-level read (executionDepth === 0), where
  // there is no active computation for readMemo() to subscribe afterward.
  // Keep it unguarded so a downstream effect error propagates after the memo
  // value has committed.
  flushIfNeeded();

  return changed;
}

function runEffect(node: EffectNode): void {
  if (node.state === 'disposed') {
    return;
  }

  if (node.state === 'running') {
    throw new Error('Circular reactive update detected.');
  }

  try {
    // Dependency checks can recompute upstream memos and therefore throw. Keep
    // them inside the same failure boundary as the effect body so the effect
    // never remains half-live with its previous cleanup stranded.
    if (node.state === 'check') {
      const changed = hasSourceChanged(node);

      // One of those upstream computations may dispose the owner this effect
      // shares with it. Stop here rather than writing the state or running the
      // body: writing 'clean' would resurrect a torn-down effect, and running
      // it would throw against an owner that no longer accepts owned work —
      // surfacing out of whatever signal write triggered the flush.
      if (isDisposed(node)) {
        flushIfNeeded();
        return;
      }

      if (!changed) {
        node.state = 'clean';
        flushIfNeeded();
        return;
      }
    }

    if (node.state === 'clean') {
      flushIfNeeded();
      return;
    }
    clearOwner(node.owner);

    // The previous run's cleanups are user code and may dispose this effect's
    // owner. Stop before claiming 'running' or running the body: the owner no
    // longer accepts owned work, so proceeding would surface an internal
    // teardown error out of whatever signal write triggered this flush.
    if (isDisposed(node)) {
      flushIfNeeded();
      return;
    }

    cleanupSources(node);
    node.state = 'running';

    const cleanup = runComputation(node, node.owner, node.fn);
    assertSynchronousResult(cleanup, 'effect()');

    if (isCleanup(cleanup)) {
      if (isDisposed(node)) {
        // The body disposed its own owner and still returned a cleanup. That
        // scope is already gone, so the cleanup cannot be registered on it —
        // run it now, which is what "runs on dispose" means for this run,
        // rather than throwing or silently dropping the teardown.
        runCleanup(cleanup);
      } else {
        // Returning a function is supported as a convenience; onCleanup() is
        // still the primary hook for registering multiple per-run cleanups.
        addOwnerCleanup(node.owner, cleanup);
      }
    }

    if (node.state === 'running') {
      node.state = 'clean';
    }

    flushIfNeeded();
  } catch (error) {
    cleanupSources(node);
    disposeOwnerAfterError(node.owner);
    try {
      flushIfNeeded();
    } catch {
      // Preserve the original effect error over a secondary effect error.
    }
    throw error;
  }
}

function hasSourceChanged(node: ComputationNode): boolean {
  for (const [source, version] of node.sources) {
    if (source.kind === 'memo') {
      ensureMemo(source);
    }

    if (source.version !== version) {
      return true;
    }
  }

  return false;
}

function runComputation<T>(
  node: ComputationNode,
  owner: Owner,
  fn: () => T,
): T {
  executionDepth += 1;
  // Both callers reject a disposed node immediately before entering here.
  // Owner disposal runs the node finalizer synchronously, so that check also
  // guarantees this owner is live without repeating assertOwnerActive() on
  // every computation run.

  try {
    return runWithExecutionContext(node, owner, fn);
  } finally {
    executionDepth -= 1;
  }
}

function trackSource(source: SourceNode): void {
  const activeComputation = getActiveComputation<ComputationNode>();

  if (!activeComputation || activeComputation.state === 'disposed') {
    return;
  }

  source.subscribers.add(activeComputation);
  activeComputation.sources.set(source, source.version);
}

function cleanupSources(node: ComputationNode): void {
  for (const source of node.sources.keys()) {
    source.subscribers.delete(node);
  }

  node.sources.clear();
}

function markSubscribersDirty(source: SourceNode): void {
  for (const subscriber of [...source.subscribers]) {
    if (subscriber.kind === 'memo') {
      markMemoDirty(subscriber);
    } else {
      markEffectDirty(subscriber);
    }
  }
}

function markMemoDirty(node: MemoNode<unknown>): void {
  if (node.state === 'disposed') {
    return;
  }

  if (node.state === 'running') {
    throw new Error('Circular reactive update detected.');
  }

  if (node.state !== 'dirty') {
    node.state = 'dirty';
    markMemoSubscribersCheck(node);
  }
}

function markMemoSubscribersCheck(node: MemoNode<unknown>): void {
  for (const subscriber of [...node.subscribers]) {
    if (subscriber.kind === 'memo') {
      markMemoCheck(subscriber);
    } else {
      markEffectCheck(subscriber);
    }
  }
}

function markMemoCheck(node: MemoNode<unknown>): void {
  if (node.state === 'disposed') {
    return;
  }

  if (node.state === 'running') {
    throw new Error('Circular reactive update detected.');
  }

  if (node.state === 'clean') {
    node.state = 'check';
    markMemoSubscribersCheck(node);
  }
}

function markEffectDirty(node: EffectNode): void {
  if (node.state === 'disposed') {
    return;
  }

  node.state = 'dirty';
  enqueueEffect(node);
}

function markEffectCheck(node: EffectNode): void {
  if (node.state === 'disposed') {
    return;
  }

  if (node.state !== 'dirty') {
    // If an effect writes to a memo dependency while it is running, schedule
    // a follow-up pass instead of recursively re-entering the same effect.
    node.state = node.state === 'running' ? 'dirty' : 'check';
  }

  enqueueEffect(node);
}

function enqueueEffect(node: EffectNode): void {
  if (node.queued || node.state === 'disposed') {
    return;
  }

  node.queued = true;
  effectQueue.push(node);
}

function flushIfNeeded(): void {
  if (batchDepth === 0 && executionDepth === 0 && !flushing) {
    flushEffects();
  }
}

function flushEffects(): void {
  if (flushing || batchDepth > 0 || effectQueue.length === 0) {
    return;
  }

  flushing = true;

  let firstError: unknown;
  let hasError = false;
  const effectRuns = new Map<EffectNode, number>();
  let readIndex = 0;

  try {
    // Drain by cursor instead of removing the first array item. Effects may
    // append more work while this loop is running; the growing length keeps
    // that work in the same flush without making wide fan-out quadratic.
    while (readIndex < effectQueue.length) {
      const node = effectQueue[readIndex];
      readIndex += 1;

      if (!node) {
        continue;
      }

      node.queued = false;

      const runs = (effectRuns.get(node) ?? 0) + 1;
      effectRuns.set(node, runs);

      // Guard repeated execution, not queue width: a signal may legitimately
      // fan out to thousands of independent effects that each run once.
      if (runs > maxEffectRunsPerFlush) {
        if (!hasError) {
          firstError = new Error('Reactive update depth exceeded.');
          hasError = true;
        }

        // A depth failure is terminal for the looping effect, just like any
        // other effect failure. Dispose it before clearing the remaining
        // queue so its subscriptions and current-run cleanup cannot make the
        // same cycle fail another thousand times on every later write.
        // Teardown errors must not replace the depth error, and work enqueued
        // by teardown is deliberately cleared with the unread tail below.
        disposeOwnerAfterError(node.owner);
        clearEffectQueue(readIndex);
        break;
      }

      try {
        runEffect(node);
      } catch (error) {
        if (!hasError) {
          firstError = error;
          hasError = true;
        }
      }
    }
  } finally {
    // Normal completion has consumed every entry. On an unexpected internal
    // failure, also release queued flags on the unread tail so future writes
    // are not suppressed by stale queue state.
    clearEffectQueue(readIndex);
    flushing = false;
  }

  // A separate flag (not a firstError !== undefined check) so an effect that
  // throws `undefined` still rethrows instead of being read as "no error".
  if (hasError) {
    throw firstError;
  }
}

function clearEffectQueue(startIndex: number): void {
  for (let index = startIndex; index < effectQueue.length; index += 1) {
    const node = effectQueue[index];

    if (node) {
      node.queued = false;
    }
  }

  effectQueue.length = 0;
}

function clearOwnerAfterError(owner: Owner): void {
  try {
    clearOwner(owner);
  } catch {
    // Preserve the original computation error.
  }
}

function disposeOwnerAfterError(owner: Owner): void {
  try {
    disposeOwner(owner);
  } catch {
    // Preserve the original computation error.
  }
}

function isCleanup(value: unknown): value is Cleanup {
  return typeof value === 'function';
}
