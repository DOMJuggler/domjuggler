import { createEffect } from '../internal/graph.js';
import type { Cleanup } from './types.js';

type SynchronousEffect<Result> = (() => Result) &
  (0 extends 1 & Result
    ? unknown
    : [Extract<Result, PromiseLike<unknown>>] extends [never]
      ? unknown
      : never);

/**
 * Runs a side-effect immediately, tracks every signal/memo read it makes, and
 * reruns it when any of those sources change. The body must be synchronous:
 * after an `await`, reads and cleanup ownership cannot belong to the run, so
 * Promise-returning callbacks are rejected.
 *
 * Disposal edge cases: a cleanup returned after its owner already closed runs
 * immediately, since no live scope is left to attach it to; a rerun whose owner
 * was closed by the previous cleanup is abandoned rather than run again. Only
 * explicit registration after disposal — `onCleanup()`, a nested scope, another
 * effect or memo — throws.
 *
 * @param fn - The effect body; the cleanup it returns runs before each rerun
 * and on dispose.
 * @returns A cleanup that disposes the effect: subscriptions, owned child
 * scopes, and the latest `onCleanup()` registrations.
 */
export function effect<Result>(fn: SynchronousEffect<Result>): Cleanup {
  return createEffect(fn);
}
