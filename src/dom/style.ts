import type { MaybeAccessor } from '../core/types.js';
import { resolveValue } from '../internal/utils.js';

// Accepted shapes for inline styles:
//   - "color: red; font-size: 14px"           — a raw CSS string
//   - { color: "red", fontSize: 14 }          — an object of CSS properties
//     (CSS custom properties like "--brand" are also supported)
export type StyleValue =
  | string
  | Record<string, string | number | null | undefined>;

// Applies inline styles to an HTMLElement.
// - String values replace the entire inline style via cssText.
// - Object values are applied property-by-property. CSS custom properties
//   (names starting with "--") use setProperty(); standard properties are
//   assigned directly to the CSSStyleDeclaration.
// Null/undefined property values are cleared (set to empty string).
export function style(
  node: HTMLElement,
  value: MaybeAccessor<StyleValue>,
): void {
  const resolved = resolveValue(value);

  // Raw CSS string — overwrite the entire inline style.
  if (typeof resolved === 'string') {
    node.style.cssText = resolved;
    return;
  }

  // Object of property/value pairs — apply each one individually.
  for (const [name, rawValue] of Object.entries(resolved)) {
    const nextValue = rawValue == null ? '' : String(rawValue);

    // CSS custom properties (e.g. "--brand-color") must use setProperty.
    if (name.startsWith('--')) {
      node.style.setProperty(name, nextValue);
      continue;
    }

    // Standard properties (e.g. "fontSize") are set directly.
    (node.style as unknown as Record<string, string>)[name] = nextValue;
  }
}
