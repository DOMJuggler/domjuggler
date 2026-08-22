// Reads an HTML attribute that contains a JSON-encoded value and parses it.
// Returns `fallback` only when the attribute is missing. Invalid JSON throws so
// scheduled hydration can report malformed island configuration through its
// normal error path instead of silently replacing it with different props.
export function parseJsonAttribute<T>(
  element: Element,
  attributeName: string,
  fallback: T,
): T {
  const rawValue = element.getAttribute(attributeName);

  if (rawValue === null) {
    return fallback;
  }

  return JSON.parse(rawValue) as T;
}
