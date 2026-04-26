import { createSignal } from '../internal/graph.js';
import type { Accessor, Setter } from './types.js';

// Creates a reactive signal — the fundamental unit of state in domjuggler.
// Returns a [read, write] tuple:
//   - read()  returns the current value.
//   - write() sets a new value (accepts a raw value or an updater function)
//             and returns the updated value.
export function signal<T>(initial: T): [Accessor<T>, Setter<T>] {
  return createSignal(initial);
}
