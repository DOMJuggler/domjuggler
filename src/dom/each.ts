import type { MaybeAccessor } from '../core/types.js';
import { resolveValue } from '../internal/utils.js';

// Iterates over a (possibly reactive) list and maps each item through a
// `render` callback. The `key` function extracts a stable identity for each
// item so that future reactive updates can reconcile which items were added,
// moved, or removed. Returns an array of render results.
export function each<Item, Key, Result>(
  items: MaybeAccessor<readonly Item[]>,
  key: (item: Item, index: number) => Key,
  render: (item: Item, index: number, key: Key) => Result,
): Result[] {
  return resolveValue(items).map((item, index) => {
    const itemKey = key(item, index);
    return render(item, index, itemKey);
  });
}
