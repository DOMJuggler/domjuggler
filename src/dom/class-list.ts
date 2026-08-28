import type { Cleanup, MaybeAccessor } from '../core/types.js';
import { bindValue } from './bind.js';

/**
 * Accepted shapes for class values:
 * - `"foo bar"` — a plain space-separated class string
 * - `["foo", "bar"]` — an array of class names
 * - `{ foo: true, bar: false }` — an object where truthy values include the
 *   key
 *
 * Every shape splits on whitespace, so a key may name several classes:
 * `{ "foo bar": true }` matches `"foo bar"`.
 */
export type ClassListValue =
  | string
  | readonly string[]
  | Record<string, boolean | null | undefined>;

/**
 * Patches classes based on a flexible class-list value. Every input shape
 * controls only its named classes so unrelated existing classes survive
 * enhancement. Accepts both static values (one-shot write) and reactive
 * accessors (kept in sync).
 *
 * @param node - The element whose `classList` is patched.
 * @param value - A `ClassListValue` (string, array, or record), static or
 * reactive.
 * @returns A cleanup that stops the binding.
 *
 * @example
 * ```ts
 * classList(panel, () => ({ open: open(), busy: loading() }));
 * ```
 */
export function classList(
  node: Element,
  value: MaybeAccessor<ClassListValue>,
): Cleanup {
  let previousKeys = new Set<string>();

  return bindValue(value, (resolved) => {
    const next = normalizeClassListValue(resolved);

    for (const className of previousKeys) {
      if (!next.keys.has(className)) {
        node.classList.remove(className);
      }
    }

    for (const className of next.keys) {
      node.classList.toggle(className, next.enabled.has(className));
    }

    previousKeys = next.keys;
  });
}

function normalizeClassListValue(value: ClassListValue): {
  enabled: Set<string>;
  keys: Set<string>;
} {
  if (typeof value === 'string') {
    const keys = new Set(splitClassNames(value));
    return { enabled: keys, keys };
  }

  if (Array.isArray(value)) {
    const keys = new Set(value.flatMap(splitClassNames));
    return { enabled: keys, keys };
  }

  const keys = new Set<string>();
  const enabled = new Set<string>();

  // Object keys are split like the string and array forms, so `{ "foo bar":
  // true }` controls two classes instead of reaching DOMTokenList with an
  // invalid token. Splitting lets two keys name the same class, so a falsy
  // entry clears an earlier truthy one — last entry wins, matching how a
  // duplicate literal key already behaves.
  for (const [className, isEnabled] of Object.entries(value)) {
    for (const name of splitClassNames(className)) {
      keys.add(name);

      if (isEnabled) {
        enabled.add(name);
      } else {
        enabled.delete(name);
      }
    }
  }

  return { enabled, keys };
}

function splitClassNames(value: string): string[] {
  return value.trim().split(/\s+/).filter(Boolean);
}
