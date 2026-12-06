// Finds all island elements within a DOM subtree that match `selector`.
// Also checks the root node itself, so if the root is an island it will
// be included. A Set is used to deduplicate in case the root matches
// and also appears in the querySelectorAll results.
const ELEMENT_NODE = 1;

export function collectIslands(root: ParentNode, selector: string): Element[] {
  const islands = new Set<Element>();

  // nodeType is realm-independent; instanceof Element would miss an element
  // created by another Window (for example, an iframe document).
  if (root.nodeType === ELEMENT_NODE) {
    const element = root as Element;

    if (element.matches(selector)) {
      islands.add(element);
    }
  }

  // Collect all matching descendants. No guard here: a root that cannot be
  // queried throws, like an invalid selector, so scan() reports the
  // configuration error instead of quietly finding nothing.
  root.querySelectorAll(selector).forEach((element) => {
    islands.add(element);
  });

  return [...islands];
}
