import { createEffect } from '../internal/graph.js';
import type { Cleanup } from './types.js';

type SynchronousEffect<Result> = (() => Result) &
  ([Result] extends [never]
    ? unknown
    : Result extends PromiseLike<unknown>
      ? never
      : unknown);

/**
 * Runs a side-effect immediately, tracks every signal/memo read it makes, and
 * reruns it when any of those sources change. The cleanup returned by `fn`
 * runs before each rerun and on dispose. The effect body is synchronous:
 * Promise-returning callbacks are rejected because reads and cleanup ownership
 * after an `await` cannot belong to the effect run.
 *
 * If an effect returns a cleanup but its owner closes before that cleanup can
 * be registered, the cleanup runs immediately rather than throwing or being
 * dropped — there is no live scope left to attach it to. A rerun whose owner
 * was closed by the previous run's cleanup is abandoned instead of running the
 * body again. Registering work explicitly after disposal — `onCleanup()`, a
 * nested scope, another effect or memo — still throws.
 *
 * @param fn - The effect body; the cleanup it returns is tied to that run.
 * @returns A cleanup that disposes the effect: subscriptions, owned child
 * scopes, and the latest `onCleanup()` registrations.
 *
 * @example
 * ```ts
 * const [delay, setDelay] = signal(1000);
 *
 * const stop = effect(() => {
 *   const id = setInterval(tick, delay());
 *   return () => clearInterval(id); // runs before each rerun and on stop()
 * });
 * ```
 */
export function effect<Result>(fn: SynchronousEffect<Result>): Cleanup {
  return createEffect(fn);
}
