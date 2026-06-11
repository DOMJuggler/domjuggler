import type { Cleanup, MaybeAccessor } from '../core/types.js';
import { bindValue } from './bind.js';

/**
 * Accepted shapes for inline styles:
 * - `"color: red; font-size: 14px"` — a raw CSS string
 * - `{ color: 'red', fontSize: 14 }` — an object of CSS properties
 *   (CSS custom properties like `"--brand"` are also supported)
 */
export type StyleValue =
  | string
  | Record<string, string | number | null | undefined>;

/**
 * Applies inline styles to an HTMLElement.
 * - String values are parsed as CSS declarations and patched by property
 *   name.
 * - Object values are applied property-by-property. CSS custom properties
 *   and kebab-case names use `setProperty()`; camelCase properties are
 *   assigned directly to the `CSSStyleDeclaration`.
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
        applyStyleValue(node, name, '');
      }
    }

    for (const [name, nextValue] of declarations) {
      applyStyleValue(node, name, nextValue);
    }

    previousKeys = new Set(declarations.keys());
  });
}

function normalizeStyleValue(
  node: HTMLElement,
  value: StyleValue,
): Map<string, string> {
  if (typeof value === 'string') {
    return parseCssText(node, value);
  }

  const declarations = new Map<string, string>();

  for (const [name, rawValue] of Object.entries(value)) {
    declarations.set(name, rawValue == null ? '' : String(rawValue));
  }

  return declarations;
}

function parseCssText(node: HTMLElement, cssText: string): Map<string, string> {
  const declarations = new Map<string, string>();
  const scratch = node.ownerDocument.createElement('div');

  scratch.style.cssText = cssText;

  for (let index = 0; index < scratch.style.length; index += 1) {
    const name = scratch.style.item(index);
    declarations.set(name, scratch.style.getPropertyValue(name));
  }

  return declarations;
}

function applyStyleValue(node: HTMLElement, name: string, value: string): void {
  // CSS custom properties and kebab-case names must use setProperty.
  if (name.startsWith('--') || name.includes('-')) {
    node.style.setProperty(name, value);
    return;
  }

  // Standard properties (e.g. "fontSize") are set directly.
  (node.style as unknown as Record<string, string>)[name] = value;
}
