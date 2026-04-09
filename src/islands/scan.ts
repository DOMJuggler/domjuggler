// Finds all island elements within a DOM subtree that match `selector`.
// Also checks the root node itself, so if the root is an island it will
// be included. A Set is used to deduplicate in case the root matches
// and also appears in the querySelectorAll results.
export function collectIslands(root: ParentNode, selector: string): Element[] {
  const islands = new Set<Element>();

  // Check whether the root element itself is an island.
  if (root instanceof Element && root.matches(selector)) {
    islands.add(root);
  }

  // Collect all matching descendants.
  if ('querySelectorAll' in root) {
    root.querySelectorAll(selector).forEach((element) => {
      islands.add(element);
    });
  }

  return [...islands];
}
