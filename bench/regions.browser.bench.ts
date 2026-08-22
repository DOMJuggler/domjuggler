import { bench, describe } from 'vitest';
import { signal } from '../src/core/index.js';
import { each, enhance } from '../src/dom/index.js';

// Keyed list reconciliation benchmarks for `each`, run in a real browser. Each
// bench applies an operation and its inverse so the list returns to its base
// order for the next iteration, keeping the measurement stable. Run with
// `npm run bench`. These report only — they are never a pass/fail gate.

function range(start: number, count: number): number[] {
  return Array.from({ length: count }, (_, index) => start + index);
}

function shuffle(input: readonly number[]): number[] {
  const out = [...input];

  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const a = out[i];
    const b = out[j];

    if (a !== undefined && b !== undefined) {
      out[i] = b;
      out[j] = a;
    }
  }

  return out;
}

// Builds a live keyed list and returns its setter. The list stays mounted for
// the whole benchmark so each bench measures reconciliation, not first render.
function setupList(
  initial: readonly number[],
): (items: readonly number[]) => void {
  const root = document.createElement('ul');
  document.body.append(root);

  const [items, setItems] = signal<readonly number[]>(initial);

  enhance(root, () => {
    each(
      root,
      items,
      (item) => item,
      (item) => {
        const li = document.createElement('li');
        li.textContent = String(item());
        return li;
      },
    );
  });

  return setItems;
}

const SIZE = 1000;
const base = range(0, SIZE);

describe(`keyed each reconciliation (${SIZE} rows)`, () => {
  const appendTarget = setupList(base);
  const appended = [...base, ...range(SIZE, 100)];

  bench('append + remove 100 at end', () => {
    appendTarget(appended);
    appendTarget(base);
  });

  const prependTarget = setupList(base);
  const prepended = [...range(-100, 100), ...base];

  bench('prepend + remove 100 at start', () => {
    prependTarget(prepended);
    prependTarget(base);
  });

  const reverseTarget = setupList(base);
  const reversed = [...base].reverse();

  bench('reverse <-> restore', () => {
    reverseTarget(reversed);
    reverseTarget(base);
  });

  const shuffleTarget = setupList(base);
  const shuffled = shuffle(base);

  bench('shuffle <-> restore', () => {
    shuffleTarget(shuffled);
    shuffleTarget(base);
  });

  // Clearing disposes every row's owner individually; O(1) sibling
  // detachment keeps this linear in list size.
  const clearTarget = setupList(base);

  bench('clear <-> rebuild', () => {
    clearTarget([]);
    clearTarget(base);
  });
});

// Half the rows render no nodes. A per-row forward rescan for the insertion
// reference would degrade toward O(n^2) here; carrying the reference leftward
// keeps it linear. Reports only — never gates.
describe(`keyed each with empty rows (${SIZE} rows)`, () => {
  function setupSparseList(
    initial: readonly number[],
  ): (items: readonly number[]) => void {
    const root = document.createElement('ul');
    document.body.append(root);

    const [items, setItems] = signal<readonly number[]>(initial);

    enhance(root, () => {
      each(
        root,
        items,
        (item) => item,
        (item) => {
          // Even keys render nothing; odd keys render a node.
          if (item() % 2 === 0) {
            return null;
          }

          const li = document.createElement('li');
          li.textContent = String(item());
          return li;
        },
      );
    });

    return setItems;
  }

  const sparseTarget = setupSparseList(base);
  const sparseReversed = [...base].reverse();

  bench('reverse <-> restore (half empty rows)', () => {
    sparseTarget(sparseReversed);
    sparseTarget(base);
  });
});
