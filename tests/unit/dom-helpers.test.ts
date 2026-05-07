import { describe, expect, test } from 'vitest';
import { each, when } from '../../src/dom/index.js';

describe('DOM helper scaffolds', () => {
  test('when evaluates only the selected branch once', () => {
    const calls: string[] = [];

    const truthy = when(
      true,
      () => {
        calls.push('truthy render');
        return 'yes';
      },
      () => {
        calls.push('truthy fallback');
        return 'no';
      },
    );

    const falsy = when(
      false,
      () => {
        calls.push('falsy render');
        return 'yes';
      },
      () => {
        calls.push('falsy fallback');
        return 'no';
      },
    );

    const empty = when(false, () => {
      calls.push('empty render');
      return 'yes';
    });

    expect(truthy).toBe('yes');
    expect(falsy).toBe('no');
    expect(empty).toBeUndefined();
    expect(calls).toEqual(['truthy render', 'falsy fallback']);
  });

  test('when and each resolve accessors as one-shot helpers', () => {
    let visible = true;
    let items = ['a', 'b'];

    const first = when(
      () => visible,
      () => 'shown',
      () => 'hidden',
    );

    visible = false;

    expect(first).toBe('shown');

    const rendered = each(
      () => items,
      (item) => item,
      (item, index, key) => `${index}:${key}:${item}`,
    );

    items = ['c'];

    expect(rendered).toEqual(['0:a:a', '1:b:b']);
  });
});
