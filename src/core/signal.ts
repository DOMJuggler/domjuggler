import { createSignal } from '../internal/graph.js';
import type { Accessor, Setter } from './types.js';

/**
 * Creates a reactive signal — the fundamental unit of state in domjuggler.
 *
 * @param initial - The signal's starting value.
 * @returns A `[read, write]` tuple. `read()` returns the current value and
 * subscribes the running effect/memo to it. `write()` takes a value or an
 * updater `(current) => next` — a function is always the updater, so store one
 * as `write(() => fn)` — and returns the updated value.
 */
export function signal<T>(initial: T): [Accessor<T>, Setter<T>] {
  return createSignal(initial);
}
