// Gating size budgets for the published entries. Smallness is a core product
// claim, so unlike the advisory size report this DOES fail the gate: each
// entry's gzipped import closure must stay under its budget.
//
// Budgets carry ~20-25% headroom over the size at the time they were set.
// Raising one is a deliberate, reviewed decision — do it in the same change
// that grows the entry, and say why in that change's description.
//
// Measurement is imported from size.mjs so the report and the gate can never
// disagree about what is being measured.

import { kb, measureEntries } from './size.mjs';

// Gzipped budget per entry, in bytes. Set 2026-07-19 against gzip sizes of
// 5.76 / 2.26 / 4.11 / 1.86 / 4.64 KB respectively.
const budgets = new Map([
  ['domjuggler', 7168],
  ['domjuggler/core', 3072],
  ['domjuggler/dom', 5120],
  ['domjuggler/islands', 2560],
  ['domjuggler/standalone', 6144],
]);

const rows = measureEntries();
let failed = false;

console.log('\nsize budget check (gzipped import closure)');

for (const { entry, gzip } of rows) {
  const budget = budgets.get(entry.name);

  if (budget === undefined) {
    console.error(`  ✗ ${entry.name}: no budget defined — add one here.`);
    failed = true;
    continue;
  }

  if (gzip > budget) {
    console.error(
      `  ✗ ${entry.name}: ${kb(gzip)} exceeds its ${kb(budget)} budget`,
    );
    failed = true;
  } else {
    console.log(`  ✓ ${entry.name}: ${kb(gzip)} within ${kb(budget)}`);
  }
}

for (const name of budgets.keys()) {
  if (!rows.some((row) => row.entry.name === name)) {
    console.error(`  ✗ budget for unknown entry ${name} — remove or fix it.`);
    failed = true;
  }
}

if (failed) {
  process.exit(1);
}
