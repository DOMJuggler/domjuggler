import type { Cleanup, MaybeAccessor } from '../core/types.js';
import { bindValue } from './bind.js';

/**
 * Accepted shapes for inline styles:
 * - `"color: red; font-size: 14px"` — a raw CSS string
 * - `{ color: 'red', fontSize: '14px' }` — an object of CSS properties
 *   (CSS custom properties like `"--brand"` are also supported)
 */
export type StyleValue =
  | string
  | Record<string, string | number | null | undefined>;

/**
 * Applies inline styles to an HTMLElement.
 * - String values are parsed as CSS declarations and patched by property
 *   name; declaration priority (`!important`) is preserved.
 * - Object values are applied property-by-property. CSS custom properties
 *   and kebab-case names use `setProperty()`; camelCase properties are
 *   assigned directly to the `CSSStyleDeclaration`. Non-style CSSOM members
 *   such as `cssText` are ignored.
 * - Numeric values are stringified as-is; units are not inferred. Use strings
 *   such as `'14px'` for length-valued properties.
 * Null/undefined property values are cleared (set to empty string). Accepts
 * both static values (one-shot write) and reactive accessors (kept in sync).
 *
 * @param node - The element whose inline style is patched.
 * @param value - A `StyleValue` (CSS string or property record), static or
 * reactive.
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
    const declarations = normalizeStyleValue(node, resolved);

    for (const name of previousKeys) {
      if (!declarations.has(name)) {
        applyStyleValue(node, name, '', '');
      }
    }

    for (const [name, declaration] of declarations) {
      applyStyleValue(node, name, declaration.value, declaration.priority);
    }

    previousKeys = new Set(declarations.keys());
  });
}

interface StyleDeclaration {
  readonly priority: string;
  readonly value: string;
}

function normalizeStyleValue(
  node: HTMLElement,
  value: StyleValue,
): Map<string, StyleDeclaration> {
  if (typeof value === 'string') {
    return parseCssText(node, value);
  }

  const declarations = new Map<string, StyleDeclaration>();

  for (const [name, rawValue] of Object.entries(value)) {
    declarations.set(name, {
      priority: '',
      value: rawValue == null ? '' : String(rawValue),
    });
  }

  return declarations;
}

function parseCssText(
  node: HTMLElement,
  cssText: string,
): Map<string, StyleDeclaration> {
  const declarations = new Map<string, StyleDeclaration>();
  const scratch = node.ownerDocument.createElement('div');

  scratch.style.cssText = cssText;

  for (let index = 0; index < scratch.style.length; index += 1) {
    const name = scratch.style.item(index);
    declarations.set(name, {
      priority: scratch.style.getPropertyPriority(name),
      value: scratch.style.getPropertyValue(name),
    });
  }

  return declarations;
}

function applyStyleValue(
  node: HTMLElement,
  name: string,
  value: string,
  priority: string,
): void {
  // Direct assignment cannot carry a declaration priority, and CSS custom
  // properties and kebab-case names must use setProperty in any case.
  if (priority !== '' || name.startsWith('--') || name.includes('-')) {
    node.style.setProperty(name, value, priority);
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
