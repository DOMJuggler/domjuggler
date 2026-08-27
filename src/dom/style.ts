import type { Cleanup, MaybeAccessor } from '../core/types.js';
import { bindValue } from './bind.js';

/**
 * An object of inline CSS properties. CSS custom properties such as
 * `"--brand"`, kebab-case names, and camelCase names are supported.
 */
export type StyleValue = Record<string, string | number | null | undefined>;

/**
 * Applies inline styles to an HTMLElement.
 * CSS custom properties and kebab-case names use `setProperty()`; camelCase
 * properties are assigned directly to the `CSSStyleDeclaration`. Non-style
 * CSSOM members such as `cssText` are ignored. Numeric values are stringified
 * as-is; units are not inferred, so use strings such as `'14px'` for
 * length-valued properties. Null/undefined property values are cleared (set to
 * empty string). Accepts both static values (one-shot write) and reactive
 * accessors (kept in sync).
 *
 * @param node - The element whose inline style is patched.
 * @param value - A `StyleValue`, static or reactive.
 * @returns A cleanup that stops the binding.
 *
 * @example
 * ```ts
 * style(meter, () => ({ width: `${percent()}%` }));
 * ```
 */
export function style(
  node: HTMLElement,
  value: MaybeAccessor<StyleValue>,
): Cleanup {
  let previousKeys = new Set<string>();

  return bindValue(value, (resolved) => {
    const nextKeys = new Set(Object.keys(resolved));

    for (const name of previousKeys) {
      if (!nextKeys.has(name)) {
        applyStyleValue(node, name, '');
      }
    }

    for (const [name, rawValue] of Object.entries(resolved)) {
      applyStyleValue(node, name, rawValue == null ? '' : String(rawValue));
    }

    previousKeys = nextKeys;
  });
}

function applyStyleValue(node: HTMLElement, name: string, value: string): void {
  // CSS custom properties and kebab-case names are not CSSStyleDeclaration
  // members, so they can only be written through setProperty.
  if (name.startsWith('--') || name.includes('-')) {
    node.style.setProperty(name, value);
    return;
  }

  const declaration = node.style as unknown as Record<string, unknown>;

  // Standard properties (e.g. "fontSize") expose string values on the
  // CSSStyleDeclaration. Ignore control and non-style members: assigning
  // cssText would replace every inline declaration, while names such as
  // length or setProperty are not CSS properties at all.
  // Indexed getters such as style[0] also return strings, but indexed setters
  // are unsupported.
  if (
    name === 'cssText' ||
    /^\d/.test(name) ||
    typeof declaration[name] !== 'string'
  ) {
    return;
  }

  declaration[name] = value;
}
