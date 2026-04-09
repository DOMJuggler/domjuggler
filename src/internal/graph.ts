// Placeholder for the reactive dependency graph that will track signal-to-
// effect relationships. Marked as "planned" — once implemented, this will
// enable automatic re-execution of effects when their upstream signals change.
export interface ReactiveGraphPlaceholder {
  readonly planned: true;
}

export const graphPlaceholder: ReactiveGraphPlaceholder = {
  planned: true,
};
