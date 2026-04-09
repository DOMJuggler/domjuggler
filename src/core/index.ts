// Core reactive primitives — re-exported as the public API of the core module.
export { batch } from './batch.js';
export { onCleanup } from './cleanup.js';
export { effect } from './effect.js';
export { memo } from './memo.js';
export { root } from './root.js';
export { signal } from './signal.js';
export type {
  Accessor,
  Cleanup,
  MaybeAccessor,
  MaybeCleanup,
  Setter,
} from './types.js';
export { untrack } from './untrack.js';
