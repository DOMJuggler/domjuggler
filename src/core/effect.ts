import { createEffect } from '../internal/graph.js';
import type { Cleanup } from './types.js';

// Runs a side-effect immediately, tracks signal/memo reads, and reruns when
// upstream sources change. The returned cleanup disposes subscriptions,
// owned child scopes, and the latest onCleanup() registrations.
export function effect(fn: () => Cleanup): Cleanup;
export function effect(fn: () => void): Cleanup;
export function effect(fn: () => unknown): Cleanup {
  return createEffect(fn);
}
