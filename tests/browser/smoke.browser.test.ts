import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { text } from '../../src/dom/index.js';
import { createIslandRuntime } from '../../src/islands/index.js';

function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

test('browser smoke test can touch the DOM through domjuggler helpers', async () => {
  document.body.innerHTML = '<main><span id="label"></span></main>';

  const label = document.querySelector<HTMLSpanElement>('#label');

  if (!label) {
    throw new Error('Expected #label to exist in browser smoke test.');
  }

  text(label, 'domjuggler');

  await expect.element(page.getByText('domjuggler')).toBeInTheDocument();
});

test('load strategy cleanup cancels pending hydration', async () => {
  document.body.innerHTML = '<div data-island="demo"></div>';

  let initCalls = 0;

  const runtime = createIslandRuntime({
    resolve: async () => ({
      init() {
        initCalls += 1;
        return undefined;
      },
    }),
  });

  const cleanup = runtime.start(document);
  cleanup();

  await nextTask();

  expect(initCalls).toBe(0);
});

test('start cleanup disposes hydrated islands', async () => {
  document.body.innerHTML = '<div data-island="demo"></div>';

  let cleanupCalls = 0;
  let initCalls = 0;

  const runtime = createIslandRuntime({
    resolve: async () => ({
      init() {
        initCalls += 1;

        return () => {
          cleanupCalls += 1;
        };
      },
    }),
  });

  const cleanup = runtime.start(document);

  await nextTask();

  expect(initCalls).toBe(1);

  cleanup();

  expect(cleanupCalls).toBe(1);
});

test('runtime destroy disposes hydrated islands and is idempotent', async () => {
  document.body.innerHTML = '<div data-island="demo"></div>';

  let cleanupCalls = 0;

  const runtime = createIslandRuntime({
    resolve: async () => ({
      init() {
        return () => {
          cleanupCalls += 1;
        };
      },
    }),
  });

  runtime.start(document);

  await nextTask();

  runtime.destroy();
  runtime.destroy();

  expect(cleanupCalls).toBe(1);
});

test('multiple islands hydrate and clean up independently', async () => {
  document.body.innerHTML = `
    <div data-island="counter"></div>
    <div data-island="toggle"></div>
  `;

  const initCalls: string[] = [];
  const cleanupCalls: string[] = [];

  const runtime = createIslandRuntime({
    resolve: async (name) => ({
      init() {
        initCalls.push(name);

        return () => {
          cleanupCalls.push(name);
        };
      },
    }),
  });

  const cleanup = runtime.start(document);

  await nextTask();

  expect(initCalls.sort()).toEqual(['counter', 'toggle']);

  cleanup();

  expect(cleanupCalls.sort()).toEqual(['counter', 'toggle']);
});

test('hydrate can retry after a failed module load', async () => {
  document.body.innerHTML = '<div data-island="demo"></div>';

  const element = document.querySelector('[data-island="demo"]');

  if (!element) {
    throw new Error('Expected [data-island="demo"] to exist in browser test.');
  }

  let attempts = 0;
  let fail = true;
  let initCalls = 0;

  const runtime = createIslandRuntime({
    resolve: async () => {
      attempts += 1;

      if (fail) {
        throw new Error('module load failed');
      }

      return {
        init() {
          initCalls += 1;
          return undefined;
        },
      };
    },
  });

  await expect(runtime.hydrate(element)).rejects.toThrow('module load failed');

  fail = false;

  await runtime.hydrate(element);

  expect(attempts).toBe(2);
  expect(initCalls).toBe(1);
});
