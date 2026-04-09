import type { Accessor, Setter } from './types.js';

// Creates a reactive signal — the fundamental unit of state in domjuggler.
// Returns a [read, write] tuple:
//   - read()  returns the current value.
//   - write() sets a new value (accepts a raw value or an updater function)
//             and returns the updated value.
export function signal<T>(initial: T): [Accessor<T>, Setter<T>] {
  // Holds the latest value in a closure so both read and write share it.
  let current = initial;

  // Accessor: simply returns the closed-over value.
  const read: Accessor<T> = () => current;

  // Setter: if the caller passes a function, it is treated as an updater
  // (receives current value, returns next value). Otherwise the raw value
  // is stored directly.
  const write: Setter<T> = (value) => {
    current =
      typeof value === 'function'
        ? (value as (currentValue: T) => T)(current)
        : value;

    return current;
  };

  return [read, write];
}
