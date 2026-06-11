import { createEffect } from '../internal/graph.js';
import type { Cleanup } from './types.js';

/**
 * Runs a side-effect immediately, tracks every signal/memo read it makes, and
 * reruns it when any of those sources change. The cleanup returned by `fn`
 * runs before each rerun and on dispose.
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
export function effect(fn: () => Cleanup): Cleanup;
/**
 * Runs a side-effect immediately, tracks every signal/memo read it makes, and
 * reruns it when any of those sources change. Register teardown for each run
 * with `onCleanup()` inside the body.
 *
 * @param fn - The effect body.
 * @returns A cleanup that disposes the effect: subscriptions, owned child
 * scopes, and the latest `onCleanup()` registrations.
 */
export function effect(fn: () => void): Cleanup;
// Implementation shared by both overloads.
export function effect(fn: () => unknown): Cleanup {
  return createEffect(fn);
}
