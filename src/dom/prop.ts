import type {
  Accessor,
  AnyCallable,
  Cleanup,
  MaybeAccessor,
} from '../core/types.js';
import { bindValue } from './bind.js';

// The runtime reads every directly passed function as an accessor, so the
// callable members of a property's type require the `() => handler` form — the
// same rule a signal setter follows, with the same limit: a bare function that
// also fits as an accessor still type-checks. Non-callable members of the same
// union (an event-handler property's `null`, say) stay directly assignable. The
// `0 extends 1 & V` arm keeps `any`-typed property maps permissive.
//
// Keep this one conditional rather than a union such as
// `Accessor<V> | NonCallable<V>`. A conditional is resolved as a whole once
// `node` and `name` are inferred; a union's accessor member stays generic at
// that point, so a literal-returning accessor (`() => 'button'`) widens to
// `string` and no longer matches a literal-typed property.
type PropBinding<V> = 0 extends 1 & V
  ? MaybeAccessor<V>
  : [Extract<V, AnyCallable>] extends [never]
    ? MaybeAccessor<V>
    : Accessor<V> | Exclude<V, AnyCallable>;

/**
 * Sets a JavaScript property (not an HTML attribute) on a DOM node — `value`,
 * `checked`, `indeterminate`, and other IDL properties without a 1:1 attribute
 * mapping. Takes a static value (one-shot write) or an accessor (kept in sync).
 *
 * A directly passed function is always invoked as an accessor, never assigned.
 * To assign a function value, wrap it: `prop(picker, 'onSelect', () => handler)`.
 *
 * The write is a raw property assignment, so never bind untrusted values to
 * sink-like property names (`innerHTML`, `srcdoc`, URL properties, …).
 *
 * @param node - The object (usually a DOM node) whose property is assigned.
 * @param name - The property name to assign.
 * @param value - A static value or an accessor matching the property's type;
 * function-valued properties take the `() => handler` accessor form.
 * @returns A cleanup that stops the binding.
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
