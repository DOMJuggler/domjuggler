import type { Cleanup, MaybeAccessor } from '../core/types.js';
import { bindValue } from './bind.js';

/**
 * An object of inline CSS properties. CSS custom properties such as
 * `"--brand"`, kebab-case names, and camelCase names are supported.
 */
export type StyleValue = Record<string, string | number | null | undefined>;

/**
 * Applies inline styles to an element that has them — HTML, SVG, or MathML.
 * Custom properties and kebab-case names go through `setProperty()`; camelCase
 * names are assigned to the `CSSStyleDeclaration`; non-style CSSOM members such
 * as `cssText` are ignored. `null`/`undefined` values clear the property. Takes
 * a static value (one-shot write) or an accessor (kept in sync).
 *
 * Units are not inferred — numbers are stringified as-is, so length-valued
 * properties need strings like `'14px'`.
 *
 * @param node - The element whose inline style is patched. A bare `Element`,
 * as `querySelector()` returns, has no `style` and needs narrowing first.
 * @param value - A `StyleValue`, static or reactive.
 * @returns A cleanup that stops the binding.
 */
export function style(
  node: ElementCSSInlineStyle,
  value: MaybeAccessor<StyleValue>,
): Cleanup {
  let previousKeys = new Set<string>();

  return bindValue(value, (resolved) => {
    // Coerce every value before touching the element, so a value that cannot
    // be stringified fails the write without a partial update.
    const entries = Object.entries(resolved).map(
      ([name, rawValue]) =>
        [name, rawValue == null ? '' : String(rawValue)] as const,
    );
    const nextKeys = new Set(entries.map(([name]) => name));

    for (const name of previousKeys) {
      if (!nextKeys.has(name)) {
        applyStyleValue(node, name, '');
      }
    }

    for (const [name, text] of entries) {
      applyStyleValue(node, name, text);
    }

    previousKeys = nextKeys;
  });
}

function applyStyleValue(
  node: ElementCSSInlineStyle,
  name: string,
  value: string,
): void {
  // CSS custom properties and kebab-case names are not CSSStyleDeclaration
  // members, so they can only be written through setProperty.
  if (name.startsWith('--') || name.includes('-')) {
    node.style.setProperty(name, value);
    return;
  }

  const declaration = node.style as unknown as Record<string, unknown>;

  // Standard properties ("fontSize") expose string values on the declaration.
  // Skip the members that also do but are not CSS properties: cssText would
  // replace every inline declaration, indexed getters like style[0] have no
  // matching setter, and length/setProperty are not properties at all.
  if (
    name === 'cssText' ||
    /^\d/.test(name) ||
    typeof declaration[name] !== 'string'
  ) {
    return;
  }

  declaration[name] = value;
}
