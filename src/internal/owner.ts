// Placeholder for the ownership/context tracking system. Once implemented,
// owners will form a tree that mirrors the reactive root hierarchy, enabling
// automatic cleanup propagation and context lookup (similar to SolidJS owners).
export interface OwnerPlaceholder {
  readonly planned: true;
}

export const ownerPlaceholder: OwnerPlaceholder = {
  planned: true,
};
