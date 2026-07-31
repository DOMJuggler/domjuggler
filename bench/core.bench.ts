import { bench, describe } from 'vitest';
import { batch, effect, memo, signal } from '../src/core/index.js';

// Core reactive-graph benchmarks. Graphs are built once at module scope so each
// bench iteration measures propagation throughput rather than construction. Run
// with `npm run bench`. These report only — they are never a pass/fail gate.

const UPDATES = 1000;
const WIDE_UPDATES = 100;

// One signal feeding `width` effects; the returned setter wakes all of them.
function makeFanout(width: number): (value: number) => void {
  const [value, setValue] = signal(0);

  for (let index = 0; index < width; index += 1) {
    effect(() => {
      value();
    });
  }

  return setValue;
}

describe(`signal fan-out (${UPDATES} writes)`, () => {
  const fan10 = makeFanout(10);
  const fan100 = makeFanout(100);
  const fan1000 = makeFanout(1000);

  bench('10 effects', () => {
    for (let index = 0; index < UPDATES; index += 1) {
      fan10(index);
    }
  });

  bench('100 effects', () => {
    for (let index = 0; index < UPDATES; index += 1) {
      fan100(index);
    }
  });

  bench('1000 effects', () => {
    for (let index = 0; index < UPDATES; index += 1) {
      fan1000(index);
    }
  });
});

describe(`wide signal fan-out (${WIDE_UPDATES} writes)`, () => {
  const fan1000 = makeFanout(1000);
  const fan10000 = makeFanout(10_000);

  bench('1000 effects', () => {
    for (let index = 0; index < WIDE_UPDATES; index += 1) {
      fan1000(index);
    }
  });

  bench('10,000 effects', () => {
    for (let index = 0; index < WIDE_UPDATES; index += 1) {
      fan10000(index);
    }
  });
});

// A classic diamond: s feeds a and b, both feed c. A correct graph recomputes c
// once per change to s, not twice.
function makeDiamond(): (value: number) => void {
  const [s, setS] = signal(0);
  const a = memo(() => s() + 1);
  const b = memo(() => s() + 2);
  const c = memo(() => a() + b());

  effect(() => {
    c();
  });

  return setS;
}

// A cascade of `layers` stacked diamonds — stresses the check/dedup propagation
// that keeps shared memo branches from recomputing more than once per flush.
function makeLayeredDiamond(layers: number): (value: number) => void {
  const [s, setS] = signal(0);
  let left = memo(() => s());
  let right = memo(() => s() + 1);

  for (let index = 0; index < layers; index += 1) {
    const l = left;
    const r = right;
    left = memo(() => l() + r());
    right = memo(() => l() - r());
  }

  const finalLeft = left;
  const finalRight = right;

  effect(() => {
    finalLeft();
    finalRight();
  });

  return setS;
}

describe(`memo diamonds (${UPDATES} writes)`, () => {
  const simple = makeDiamond();
  const layered = makeLayeredDiamond(10);

  bench('simple diamond', () => {
    for (let index = 0; index < UPDATES; index += 1) {
      simple(index);
    }
  });

  bench('10-layer diamond cascade', () => {
    for (let index = 0; index < UPDATES; index += 1) {
      layered(index);
    }
  });
});

describe(`batching (${UPDATES} writes into 100 effects)`, () => {
  const setUnbatched = makeFanout(100);
  const setBatched = makeFanout(100);

  bench('unbatched: a flush per write', () => {
    for (let index = 0; index < UPDATES; index += 1) {
      setUnbatched(index);
    }
  });

  bench('batched: a single flush', () => {
    batch(() => {
      for (let index = 0; index < UPDATES; index += 1) {
        setBatched(index);
      }
    });
  });
});
