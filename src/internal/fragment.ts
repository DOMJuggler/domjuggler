const DOCUMENT_FRAGMENT_NODE = 11;

// True only for an ordinary DocumentFragment, never a ShadowRoot — and the
// distinction is the whole point. An ordinary fragment empties on insertion, so
// it stops containing its children: it cannot go on vouching for them, and any
// reference to it as a parent goes stale the moment it is inserted. A ShadowRoot
// never empties: inserting the host leaves the shadow children in place, so it
// stays a valid container.
//
// Detected by `host` rather than `instanceof ShadowRoot`, which is realm-bound
// (missing a shadow root from another window) and undefined in the non-DOM
// environments the unit tests run in.
export function isPlainDocumentFragment(node: Node): boolean {
  return node.nodeType === DOCUMENT_FRAGMENT_NODE && !('host' in node);
}
