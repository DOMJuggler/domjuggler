import type { Cleanup } from '../core/types.js';
import { scheduleTask } from '../internal/scheduler.js';
import type { IslandActivationStrategy } from './types.js';

// Must list every member of IslandActivationStrategy; the satisfies clause
// rejects entries outside the union.
const activationStrategies: Readonly<Record<IslandActivationStrategy, true>> = {
  idle: true,
  load: true,
  media: true,
  visible: true,
};

// Exact-match guard for markup-supplied strategy strings (no trimming or
// case folding) — the boundary between attribute text and the typed union.
export function isActivationStrategy(
  value: unknown,
): value is IslandActivationStrategy {
  return (
    typeof value === 'string' && Object.hasOwn(activationStrategies, value)
  );
}

export interface ScheduleHydrationOptions {
  element: Element;
  idleTimeout?: number | undefined;
  load: () => void;
  mediaQuery?: string | null;
  strategy: IslandActivationStrategy;
  visibleRootMargin?: string | undefined;
}

// Defers island hydration based on the chosen activation strategy.
// Each strategy returns a cleanup function that cancels the pending
// activation if the island is disposed before it fires.
//
// Strategies:
//   'idle'    — uses requestIdleCallback (falls back to setTimeout(1ms))
//   'visible' — uses IntersectionObserver to hydrate when scrolled into view
//   'media'   — waits for a CSS media query to match (e.g. "(min-width:768px)")
//   'load'    — (default) schedules on the microtask queue for near-immediate load
export function scheduleHydration({
  element,
  idleTimeout,
  load,
  mediaQuery,
  strategy,
  visibleRootMargin,
}: ScheduleHydrationOptions): Cleanup {
  switch (strategy) {
    // Hydrate when the browser is idle, minimising impact on input latency.
    case 'idle': {
      if ('requestIdleCallback' in globalThis) {
        const id = globalThis.requestIdleCallback(
          () => {
            load();
          },
          idleTimeout === undefined ? undefined : { timeout: idleTimeout },
        );

        return () => {
          globalThis.cancelIdleCallback(id);
        };
      }

      // Fallback for environments without requestIdleCallback.
      const timeoutId = globalThis.setTimeout(load, 1);
      return () => {
        globalThis.clearTimeout(timeoutId);
      };
    }

    // Hydrate when the element becomes visible in the viewport.
    case 'visible': {
      // If IntersectionObserver is unavailable, fall back to a scheduled load.
      // Scheduling (rather than calling load() synchronously) keeps activation
      // cancelable and lets the caller register bookkeeping before it fires.
      if (!('IntersectionObserver' in globalThis)) {
        return scheduleTask(load);
      }

      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            observer.disconnect();
            load();
          }
        },
        visibleRootMargin === undefined
          ? undefined
          : { rootMargin: visibleRootMargin },
      );

      observer.observe(element);

      return () => {
        observer.disconnect();
      };
    }

    // Hydrate when a CSS media query starts matching.
    case 'media': {
      // No query provided — schedule a load (kept async so it stays cancelable
      // and fires after the caller has registered its bookkeeping).
      if (!mediaQuery) {
        return scheduleTask(load);
      }

      const media = globalThis.matchMedia(mediaQuery);

      // Already matches — schedule a load.
      if (media.matches) {
        return scheduleTask(load);
      }

      // Listen for the query to start matching.
      const handleChange = (event: MediaQueryListEvent): void => {
        if (event.matches) {
          media.removeEventListener('change', handleChange);
          load();
        }
      };

      media.addEventListener('change', handleChange);

      return () => {
        media.removeEventListener('change', handleChange);
      };
    }

    // 'load' schedules on the microtask queue for near-immediate
    // hydration while still allowing cancellation.
    case 'load':
      return scheduleTask(load);

    default:
      throw new TypeError('Unknown island activation strategy.');
  }
}
