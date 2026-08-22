// Gating size budgets for the published entries. Smallness is a core product
// claim, so unlike the advisory size report this DOES fail the gate: each
// entry's gzipped import closure must stay under its budget.
//
// Budgets include deliberate headroom over the measured production-minified
// size. Raising one is a reviewed product decision, not a way to silence CI.
//
// Measurement is imported from size.mjs so the report and the gate can never
// disagree about what is being measured.

import { kb, measureEntries } from './size.mjs';

// Gzipped budget per entry, in bytes. Reset 2026-08-22 after making each()
// item/index accessors reactive. The measured sizes were
// 7.06 / 2.49 / 5.13 / 2.27 / 5.75 KB respectively.
const budgets = new Map([
  ['domjuggler', 8192],
  ['domjuggler/core', 3072],
  ['domjuggler/dom', 6144],
  ['domjuggler/islands', 2560],
  ['domjuggler/standalone', 6656],
]);

const rows = await measureEntries();
let failed = false;

console.log('\nsize budget check (production-minified gzip closure)');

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
