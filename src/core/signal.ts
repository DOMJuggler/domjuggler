import { createSignal } from '../internal/graph.js';
import type { Accessor, Setter } from './types.js';

/**
 * Creates a reactive signal — the fundamental unit of state in domjuggler.
 *
 * @param initial - The signal's starting value.
 * @returns A `[read, write]` tuple. `read()` returns the current value and
 * subscribes the running effect/memo to future changes. `write()` sets a new
 * value — either a raw value or an updater function `(current) => next` (the
 * `Setter` convention) — and returns the updated value.
 *
 * @example
 * ```ts
 * const [count, setCount] = signal(0);
 *
 * effect(() => console.log(count()));
 *
 * setCount(1); // logs 1
 * setCount((current) => current + 1); // logs 2
 * ```
 */
export function signal<T>(initial: T): [Accessor<T>, Setter<T>] {
  return createSignal(initial);
}
