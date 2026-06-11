import type { Cleanup, MaybeAccessor } from '../core/types.js';
import { bindValue } from './bind.js';

/**
 * Sets a JavaScript property (not an HTML attribute) on a DOM node.
 * Use this for IDL properties like `value`, `checked`, `indeterminate`, etc.
 * that do not have a 1:1 mapping with HTML attributes. Accepts both static
 * values (one-shot write) and reactive accessors (kept in sync).
 *
 * The write is a raw property assignment, so never bind untrusted values to
 * sink-like property names (`innerHTML`, `srcdoc`, URL properties, …) — see
 * the security notes in the package docs.
 *
 * @param node - The object (usually a DOM node) whose property is assigned.
 * @param name - The property name to assign.
 * @param value - A static value or an accessor matching the property's type.
 * @returns A cleanup that stops the binding.
 *
 * @example
 * ```ts
 * const [draft, setDraft] = signal('');
 * prop(input, 'value', draft);
 * ```
 */
export function prop<T extends object, K extends keyof T & string>(
  node: T,
  name: K,
  value: MaybeAccessor<T[K]>,
): Cleanup {
  return bindValue(value, (resolved) => {
    node[name] = resolved;
  });
}
