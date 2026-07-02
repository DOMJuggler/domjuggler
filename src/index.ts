// domjuggler — main entry point.
// Re-exports every public API from the three sub-modules:
//   core/    — reactive primitives (signal, effect, memo, batch, root, etc.)
//   dom/     — DOM binding helpers  (attr, classList, on, text, style, etc.)
//   islands/ — islands architecture (createIslandRuntime)

export type {
  Accessor,
  Cleanup,
  MaybeAccessor,
  MaybeCleanup,
  Setter,
} from './core/index.js';
export {
  batch,
  effect,
  memo,
  onCleanup,
  root,
  signal,
  untrack,
} from './core/index.js';
export type {
  ClassListValue,
  DomContent,
  DomSetup,
  RegionOptions,
  StyleValue,
  VoidDomSetup,
} from './dom/index.js';
export {
  attr,
  classList,
  each,
  enhance,
  mount,
  on,
  prop,
  style,
  text,
  when,
} from './dom/index.js';
export type {
  IslandActivationStrategy,
  IslandInit,
  IslandModule,
  IslandModuleLike,
  IslandRuntime,
  IslandRuntimeOptions,
} from './islands/index.js';
export { createIslandRuntime } from './islands/index.js';
