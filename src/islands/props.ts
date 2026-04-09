// Reads an HTML attribute that contains a JSON-encoded value and parses it.
// Returns `fallback` if the attribute is missing or contains invalid JSON,
// making it safe to use without error handling at the call site.
export function parseJsonAttribute<T>(
  element: Element,
  attributeName: string,
  fallback: T,
): T {
  const rawValue = element.getAttribute(attributeName);

  if (!rawValue) {
    return fallback;
  }

  try {
    return JSON.parse(rawValue) as T;
  } catch {
    return fallback;
  }
}
