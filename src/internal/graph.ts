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
  disposerFor,
  type Owner,
  runCleanup,
} from './owner.js';
import { assertSynchronousResult } from './utils.js';

// `errored` marks a memo whose computation, or whose dependency check, threw.
// Like `dirty` it recomputes on its next read, but unlike `dirty` it has not
// marked its subscribers, so the next write that reaches it does: a binding
// that survived the error then hears when the data recovers.
type NodeState =
  | 'clean'
  | 'check'
  | 'dirty'
  | 'errored'
  | 'running'
  | 'disposed';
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
  // Set when the computation or the dependency check throws, and cleared by the
  // next computation that succeeds. Marking moves an `errored` memo to `dirty`,
  // but this stays: a reader may have caught the error, so that next value is a
  // change even when it equals the value from before the error.
  failed: boolean;
  hasValue: boolean;
  // True while recomputeMemo() runs the previous run's cleanups. They belong to
  // that run, so an untracked read from them gets its value, as after disposal,
  // instead of starting a second computation that the first would then
  // duplicate. A computation that reads it meanwhile needs the next value, so
  // that read is circular.
  clearing: boolean;
  // Counts computations, equal results included: a run replaces `sources`
  // even when its value stays the same. hasSourceChanged() compares it around
  // each memo source it validates, to notice that user code recomputed this
  // memo mid-check.
  run: number;
  state: NodeState;
  value: T | undefined;
  version: number;
}

export interface EffectNode {
  // Length of the chain of effect runs that queued this effect: 1 when the
  // write came from outside a flush, otherwise one more than the effect whose
  // run made it. Set on every enqueue; flushEffects() budgets reruns with it.
  depth: number;
  readonly fn: () => unknown;
  // Creation order, which is also the order pending effects run in. See
  // flushEffects() for why that order, rather than notification order.
  readonly id: number;
  readonly kind: 'effect';
  readonly owner: Owner;
  // Never set: an effect does not run during its own dependency check, which
  // is all MemoNode.run is for.
  readonly run?: undefined;
  readonly sources: Map<SourceNode, number>;
  queued: boolean;
  state: NodeState;
  // Set for a DOM binding once its first run has succeeded. A later run that
  // throws then keeps the effect and its subscriptions instead of disposing
  // it, so it runs again on the next change. A first run that throws still
  // disposes it: the caller never got a cleanup to stop it with.
  survive: boolean;
}

// How often one effect may run in a flush before the runaway guard looks at it
// at all. Past that, the same number squared is its budget of runs × depth.
// It also caps how often one dependency check repeats: see hasSourceChanged().
const maxEffectRunsPerFlush = 1_000;

let batchDepth = 0;
let executionDepth = 0;
let flushing = false;
let nextEffectId = 0;
// Depth of the effect the flush is running right now; 0 outside a flush.
let runningDepth = 0;
// Pending effects, oldest `id` first: see enqueueEffect(). While they arrive in
// creation order the queue is a plain array read from `queueHead`; after an
// out-of-order arrival it is a binary min-heap until the queue empties.
const effectQueue: EffectNode[] = [];
let queueHead = 0;
let queueIsHeap = false;
// Counts signal writes that changed a value. See hasSourceChanged().
let writeCount = 0;
// Set when a write's marking walk reaches a running memo: a circular update.
// writeSignal() throws only after the walk, so every other subscriber is still
// marked and stays coherent with the committed value if the error is caught.
let circularWrite = false;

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
    clearing: false,
    failed: false,
    fn,
    hasValue: false,
    kind: 'memo',
    owner,
    run: 0,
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

export function createEffect(fn: () => unknown, survive = false): Cleanup {
  const owner = createOwner();
  const node: EffectNode = {
    depth: 0,
    fn,
    // Assigned before the first run, so everything that run creates — a
    // region's branch or rows included — gets a larger id than this effect.
    id: nextEffectId++,
    kind: 'effect',
    owner,
    queued: false,
    sources: new Map(),
    state: 'dirty',
    survive: false,
  };

  addOwnerFinalizer(owner, () => {
    node.state = 'disposed';
    node.queued = false;
    cleanupSources(node);
  });

  runEffect(node);
  // Only later runs survive an error; see EffectNode.survive.
  node.survive = survive;

  return disposerFor(owner);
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
  writeCount += 1;
  // Reset first: a walk cut short by a stack overflow must not leave the flag
  // set for the next, unrelated write.
  circularWrite = false;
  markSubscribersDirty(node);

  if (circularWrite) {
    circularWrite = false;
    throw new Error('Circular reactive update detected.');
  }

  flushIfNeeded();

  return node.value;
}

function isDisposed(node: ComputationNode): boolean {
  return node.state === 'disposed';
}

function readMemo<T>(node: MemoNode<T>): T {
  // A disposed memo serves its cached value, and so does a clearing one read
  // untracked (see MemoNode.clearing). Only the disposed one can lack a value:
  // the cleanups a clearing memo runs come from a run that succeeded.
  if (node.state === 'disposed' || (node.clearing && !getActiveComputation())) {
    if (!node.hasValue) {
      throw new Error('Cannot read a disposed memo.');
    }

    return node.value as T;
  }

  // A memo the dependency check recomputes may write a signal. Flushing the
  // effects that write queues mid-check would let them read and recompute the
  // chain this check is still validating, which it then recomputes again. So
  // the read counts as one computation, and a top-level read flushes once at
  // the end, as a batch would.
  let failed = true;
  executionDepth += 1;

  try {
    ensureMemo(node);
    failed = false;
  } finally {
    executionDepth -= 1;

    // The reader subscribes even when the read throws, so a binding that
    // survives the error hears when this memo's inputs change.
    //
    // The computation may have disposed this memo mid-read (it can dispose its
    // own owner). Subscribing afterwards would attach the reading computation
    // to a node that can never notify it, and a retained accessor would then
    // keep that subscriber — and everything it captured — reachable. Read
    // through a helper because the early return above narrowed `node.state`,
    // and TS cannot see that ensureMemo() may have moved it. Signal reads keep
    // their unbranched path.
    if (!isDisposed(node)) {
      trackSource(node);
    }

    if (failed) {
      try {
        flushIfNeeded();
      } catch {
        // Preserve the read's own error over a secondary effect error.
      }
    }
  }

  // Unguarded, so a downstream effect error propagates after the memo value
  // has committed.
  flushIfNeeded();

  return node.value as T;
}

function ensureMemo<T>(node: MemoNode<T>): void {
  if (node.state === 'disposed') {
    return;
  }

  // readMemo() answers an untracked read of a clearing memo itself, so a
  // computation's read or a dependency check gets here: a memo or effect that
  // depends on this one, run from its cleanups, needs the value those cleanups
  // are still clearing the way for.
  if (node.state === 'running' || node.clearing) {
    throw new Error('Circular reactive update detected.');
  }

  if (node.state === 'clean') {
    return;
  }

  if (node.state === 'check') {
    let changed: boolean;

    try {
      // A nested read may also have run this memo and failed, with its error
      // caught by the code that read it. Then compute it again, as any read
      // of a failed memo does, rather than call the cached value current.
      changed = hasSourceChanged(node) || node.failed;
    } catch (error) {
      // An upstream memo threw. Leaving this memo `errored` too means the write
      // that fixes the upstream data also marks this memo's subscribers. A
      // nested read may have recomputed it first, though (see
      // hasSourceChanged()): then its value is current and the error belongs
      // to a source it no longer reads. The cast undoes the narrowing to
      // 'check', which the check itself can change.
      if (!isDisposed(node) && (node.state as NodeState) !== 'clean') {
        node.state = 'errored';
        node.failed = true;
      }

      throw error;
    }

    // Validating sources recomputes upstream memos, and one of those
    // computations may dispose the owner this memo shares with them. Bail out
    // before writing the state or recomputing: writing 'clean' would resurrect
    // a disposed memo (letting readMemo() subscribe a reader to it), and
    // recomputing would throw on the nulled `fn` instead of serving the cached
    // value this memo is contractually still allowed to return.
    if (isDisposed(node)) {
      return;
    }

    if (!changed) {
      node.state = 'clean';
      return;
    }
  }

  recomputeMemo(node);
}

function recomputeMemo<T>(node: MemoNode<T>): void {
  const previousValue = node.value;
  const hadValue = node.hasValue;
  const compute = node.fn;

  // Disposal nulls `fn`, and ensureMemo() never routes a disposed memo here.
  // Fail closed if that invariant ever breaks: reporting "unchanged" would let
  // readMemo() hand back an uncomputed `undefined` as if it were a real value.
  if (!compute) {
    throw new Error('Cannot read a disposed memo.');
  }

  try {
    node.clearing = true;

    try {
      clearOwner(node.owner);
    } finally {
      node.clearing = false;
    }

    // Those cleanups are user code and may dispose the owner this memo belongs
    // to. Stop before claiming 'running' or computing: the owner no longer
    // accepts owned work, so proceeding would throw out of an ordinary read
    // instead of serving the cached value a disposed memo still owes.
    if (isDisposed(node)) {
      return;
    }

    cleanupSources(node);
    node.run += 1;
    node.state = 'running';

    const nextValue = runComputation(node, node.owner, compute);
    const changed =
      !hadValue || node.failed || !Object.is(previousValue, nextValue);
    node.failed = false;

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
    clearOwnerAfterError(node.owner);

    // Same reasoning on the failure path: a self-disposed memo stays disposed,
    // so a later read reports the disposed error instead of recomputing
    // against an owner that can no longer accept owned work. Otherwise the
    // memo keeps the sources it read before throwing and is left `errored`,
    // so a write to them still reaches its subscribers.
    if (node.state !== 'disposed') {
      node.state = 'errored';
      node.failed = true;
    }

    throw error;
  }
}

function runEffect(node: EffectNode): void {
  if (node.state === 'disposed') {
    return;
  }

  if (node.state === 'running') {
    throw new Error('Circular reactive update detected.');
  }

  // Set just before the body runs, once the previous run's work is cleared. A
  // failure before that point (a dependency check, a previous cleanup) leaves
  // the work of the last good run, whose value a surviving binding still shows.
  let started = false;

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
    started = true;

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
    if (node.survive && !isDisposed(node)) {
      // A binding keeps its subscriptions, and its next run is a full one. Its
      // element shows an older run than the source versions this failed run
      // recorded, so a dependency check cannot tell whether the element is
      // current. Staying `dirty` also keeps a rerun this run queued. An effect
      // has no subscribers to mark, so unlike a memo it needs no `errored`
      // state.
      node.state = 'dirty';

      // Then clear the work the failed body created, as for a memo whose
      // computation failed. After the reset, so a cleanup that disposes this
      // binding leaves it disposed, and one that writes a signal it reads
      // still queues a rerun.
      if (started) {
        clearOwnerAfterError(node.owner);
      }
    } else {
      cleanupSources(node);
      disposeOwnerAfterError(node.owner);
    }

    try {
      flushIfNeeded();
    } catch {
      // Preserve the original effect error over a secondary effect error.
    }
    throw error;
  }
}

// Validating a source recomputes it, and a memo body or cleanup may write a
// signal that an earlier source depends on, after that source was already
// found unchanged. The callers mark the node clean on `false`, which must not
// hide that write, so a pass that wrote anything is repeated. Memos that keep
// writing each other's sources never settle; like a runaway effect, they fail.
function hasSourceChanged(node: ComputationNode): boolean {
  for (let pass = 0; pass < maxEffectRunsPerFlush; pass += 1) {
    const writesBefore = writeCount;

    for (const [source, version] of node.sources) {
      if (source.kind === 'memo') {
        const run = node.run;

        ensureMemo(source);

        // That ran user code, which can write a source of this node and then
        // read the node, recomputing it mid-check. Its sources are then the
        // new run's, and the versions read so far say nothing about them. If
        // this pass wrote anything, the next one checks them, counting toward
        // the limit below; if not, the new run read them current.
        if (node.run !== run) {
          break;
        }
      }

      if (source.version !== version) {
        return true;
      }
    }

    if (writesBefore === writeCount) {
      return false;
    }
  }

  throw new Error('Reactive update depth exceeded.');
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

  // Keep the version from the run's first read. A later read can follow a
  // write the run made itself, and recording that read's version would hide
  // the change from the check the write queued: the run began from the old
  // value, so it must run again.
  if (!activeComputation.sources.has(source)) {
    activeComputation.sources.set(source, source.version);
  }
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
    circularWrite = true;
    return;
  }

  // An `errored` memo has not marked its subscribers yet, so it marks them
  // here, as a clean one does.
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
    circularWrite = true;
    return;
  }

  // An `errored` memo recomputes on its next read, so it becomes dirty rather
  // than check, and it marks its subscribers like a clean one.
  if (node.state === 'clean' || node.state === 'errored') {
    node.state = node.state === 'clean' ? 'check' : 'dirty';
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
    // a follow-up check pass instead of recursively re-entering or forcing a
    // rerun when the memo output did not change.
    node.state = 'check';
  }

  enqueueEffect(node);
}

// Subscribers usually notify in ascending id order, so the common case is an
// append and the flush reads the array by cursor, both O(1). The first effect
// that arrives older than one still pending switches the queue to a min-heap,
// which keeps arbitrary arrival orders — reversing a large list updates its
// rows' indexes in reverse creation order — at O(log n) instead of shifting a
// sorted array on every insertion.
function enqueueEffect(node: EffectNode): void {
  if (node.queued || node.state === 'disposed') {
    return;
  }

  node.queued = true;
  node.depth = runningDepth + 1;

  if (!queueIsHeap) {
    // Test for "nothing pending" first: reading index -1 of an empty array is
    // a slow property lookup on this hot path.
    if (
      queueHead === effectQueue.length ||
      (effectQueue[effectQueue.length - 1] as EffectNode).id < node.id
    ) {
      effectQueue.push(node);
      return;
    }

    // Drop the consumed prefix. What is left is sorted, and a sorted array
    // already satisfies the heap property, so no reordering is needed.
    effectQueue.copyWithin(0, queueHead);
    effectQueue.length -= queueHead;
    queueHead = 0;
    queueIsHeap = true;
  }

  let index = effectQueue.length;
  effectQueue.push(node);

  while (index > 0) {
    const parentIndex = (index - 1) >> 1;
    const parent = effectQueue[parentIndex] as EffectNode;

    if (parent.id < node.id) {
      break;
    }

    effectQueue[index] = parent;
    index = parentIndex;
  }

  effectQueue[index] = node;
}

function hasPendingEffects(): boolean {
  return queueIsHeap ? effectQueue.length > 0 : queueHead < effectQueue.length;
}

// Removes and returns the oldest pending effect. Callers check
// hasPendingEffects() first.
function dequeueEffect(): EffectNode {
  if (!queueIsHeap) {
    const oldest = effectQueue[queueHead] as EffectNode;
    queueHead += 1;
    return oldest;
  }

  const oldest = effectQueue[0] as EffectNode;
  const last = effectQueue.pop() as EffectNode;
  const length = effectQueue.length;

  if (length === 0) {
    return oldest;
  }

  let index = 0;

  while (true) {
    let child = index * 2 + 1;

    if (child >= length) {
      break;
    }

    const right = child + 1;

    if (
      right < length &&
      (effectQueue[right] as EffectNode).id <
        (effectQueue[child] as EffectNode).id
    ) {
      child = right;
    }

    const childNode = effectQueue[child] as EffectNode;

    if (last.id < childNode.id) {
      break;
    }

    effectQueue[index] = childNode;
    index = child;
  }

  effectQueue[index] = last;

  return oldest;
}

function flushIfNeeded(): void {
  if (batchDepth === 0 && executionDepth === 0 && !flushing) {
    flushEffects();
  }
}

function flushEffects(): void {
  if (flushing || batchDepth > 0 || !hasPendingEffects()) {
    return;
  }

  flushing = true;

  let firstError: unknown;
  let hasError = false;
  const effectRuns = new Map<EffectNode, number>();

  try {
    // Pending effects run oldest first, not in notification order. Notification
    // order is subscription order, and that drifts: every rerun drops a
    // computation's sources and re-tracks them, moving it behind subscribers
    // that never reran. Creation order cannot drift, and an effect always
    // exists before anything its own run creates. So a when()/each()
    // controlling effect runs before the bindings in its branches and rows,
    // and disposes an outgoing branch or row before those bindings can run
    // against the state that removed it. Work queued during the flush joins
    // the same queue, so an older effect queued mid-flush still runs before
    // younger ones that were already waiting.
    while (hasPendingEffects()) {
      const node = dequeueEffect();

      node.queued = false;

      const runs = (effectRuns.get(node) ?? 0) + 1;
      effectRuns.set(node, runs);
      // Set before the guard as well: work queued by the teardown of an
      // effect it stops is one level deeper, as for an effect that throws.
      runningDepth = node.depth;

      // A runaway update is an effect that keeps coming back through an ever
      // longer chain of effect runs, so neither number is a loop on its own.
      // A signal may fan out to thousands of effects that each run once; a
      // thousand effects writing one signal rerun its older reader a thousand
      // times, always at the same shallow depth; a long cascade runs every
      // effect once. Past the run limit the guard therefore budgets runs ×
      // depth. An effect a cycle reruns once per lap gains a level every run,
      // so it trips on its first run past the limit; one rerun many times per
      // lap trips later, within the same budget. The budget is not proof of a
      // cycle: an update that is deep and wide at once can exhaust it and
      // still be finite. Telling the two apart would take tracking which run
      // queued which.
      if (
        runs > maxEffectRunsPerFlush &&
        runs * node.depth > maxEffectRunsPerFlush * maxEffectRunsPerFlush
      ) {
        if (!hasError) {
          firstError = new Error('Reactive update depth exceeded.');
          hasError = true;
        }

        // A depth failure is terminal for the looping effect, just like any
        // other effect failure: dispose it, so its subscriptions and
        // current-run cleanup cannot make the same cycle fail again on every
        // later write, then let the rest of the update run, including work
        // its teardown queued. Any other effect that keeps looping meets the
        // same budget, so the flush still ends. Dropping the pending effects
        // instead would strand those that read a memo this update had marked:
        // later writes stop at that memo and never reach them. Teardown
        // errors must not replace the depth error.
        disposeOwnerAfterError(node.owner);
        continue;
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
    // failure, also release queued flags on what is left so future writes are
    // not suppressed by stale queue state.
    clearEffectQueue();
    flushing = false;
    runningDepth = 0;
  }

  // A separate flag (not a firstError !== undefined check) so an effect that
  // throws `undefined` still rethrows instead of being read as "no error".
  if (hasError) {
    throw firstError;
  }
}

// Every entry, consumed ones included: a consumed effect queued again is
// pending further along, and clearing its flag twice is harmless.
function clearEffectQueue(): void {
  for (const node of effectQueue) {
    node.queued = false;
  }

  effectQueue.length = 0;
  queueHead = 0;
  queueIsHeap = false;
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
