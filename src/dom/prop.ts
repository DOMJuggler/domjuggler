import type { Accessor, Cleanup, MaybeAccessor } from '../core/types.js';
import { bindValue } from './bind.js';

// Callable detection for property types. The bare `Function` interface has no
// structural call signature, so it must be matched explicitly or broad
// `Function`-typed properties would accept a direct handler that the runtime
// then invokes as an accessor.
// biome-ignore lint/complexity/noBannedTypes: mirroring the runtime's `typeof value === 'function'` check requires matching the broad Function type too.
type AnyCallable = ((...args: never[]) => unknown) | Function;

// Value type for a bound property. Function-valued properties (event-handler
// IDL attributes, custom-element callbacks) must be bound through an accessor:
// the runtime treats every directly passed function as a reactive accessor, so
// the type requires the `() => handler` form for every callable member of the
// property's type. Non-callable members of the same union (for example the
// `null` of an event-handler property) stay directly assignable — the runtime
// writes non-functions statically. The `0 extends 1 & V` arm leaves
// `any`-typed property maps as permissive as before.
type PropBinding<V> = 0 extends 1 & V
  ? MaybeAccessor<V>
  : [Extract<V, AnyCallable>] extends [never]
    ? MaybeAccessor<V>
    : Accessor<V> | Exclude<V, AnyCallable>;

/**
 * Sets a JavaScript property (not an HTML attribute) on a DOM node.
 * Use this for IDL properties like `value`, `checked`, `indeterminate`, etc.
 * that do not have a 1:1 mapping with HTML attributes. Accepts both static
 * values (one-shot write) and reactive accessors (kept in sync).
 *
 * A directly passed function is always treated as a reactive accessor and
 * invoked — never assigned. To assign a function value (an event-handler
 * property, a custom-element callback), wrap it: `() => handler`. For
 * properties whose type can hold a function, the types require that accessor
 * form for the callable members while still accepting the union's
 * non-function members (such as `null`) as direct static writes.
 *
 * The write is a raw property assignment, so never bind untrusted values to
 * sink-like property names (`innerHTML`, `srcdoc`, URL properties, …) — see
 * the security notes in the package docs.
 *
 * @param node - The object (usually a DOM node) whose property is assigned.
 * @param name - The property name to assign.
 * @param value - A static value or an accessor matching the property's type;
 * function-valued properties take the `() => handler` accessor form.
 * @returns A cleanup that stops the binding.
 *
 * @example
 * ```ts
 * const [draft, setDraft] = signal('');
 * prop(input, 'value', draft);
 *
 * // Function-valued property: the wrapper assigns `handleSelect` itself.
 * prop(picker, 'onSelect', () => handleSelect);
 * ```
 */
export function prop<T extends object, K extends keyof T & string>(
  node: T,
  name: K,
  value: PropBinding<T[K]>,
): Cleanup {
  return bindValue(value as MaybeAccessor<T[K]>, (resolved) => {
    node[name] = resolved;
  });
}
