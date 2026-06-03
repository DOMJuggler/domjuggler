import { signal } from 'domjuggler/core';

// The entire shared-state mechanism: a signal in a normal ESM module.
// Any entry point that imports this module URL gets the same closure.
export const [count, setCount] = signal(0);
