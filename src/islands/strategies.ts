import type { Cleanup } from '../core/types.js';
import { scheduleTask } from '../internal/scheduler.js';
import { noop } from '../internal/utils.js';
import type { IslandActivationStrategy } from './types.js';

export interface ScheduleHydrationOptions {
  element: Element;
  load: () => void;
  mediaQuery?: string | null;
  strategy: IslandActivationStrategy;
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
  load,
  mediaQuery,
  strategy,
}: ScheduleHydrationOptions): Cleanup {
  switch (strategy) {
    // Hydrate when the browser is idle, minimising impact on input latency.
    case 'idle': {
      if ('requestIdleCallback' in globalThis) {
        const id = globalThis.requestIdleCallback(() => {
          load();
        });

        return () => {
          globalThis.cancelIdleCallback(id);
        };
      }

      // Fallback for environments without requestIdleCallback (e.g. Safari <16).
      const timeoutId = globalThis.setTimeout(load, 1);
      return () => {
        globalThis.clearTimeout(timeoutId);
      };
    }

    // Hydrate when the element becomes visible in the viewport.
    case 'visible': {
      // If IntersectionObserver is unavailable, hydrate immediately.
      if (!('IntersectionObserver' in globalThis)) {
        load();
        return noop;
      }

      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          load();
        }
      });

      observer.observe(element);

      return () => {
        observer.disconnect();
      };
    }

    // Hydrate when a CSS media query starts matching.
    case 'media': {
      // No query provided — hydrate immediately.
      if (!mediaQuery) {
        load();
        return noop;
      }

      const media = globalThis.matchMedia(mediaQuery);

      // Already matches — hydrate immediately.
      if (media.matches) {
        load();
        return noop;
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

    // Default ('load') — schedule on the microtask queue for near-immediate
    // hydration while still allowing cancellation.
    default:
      return scheduleTask(load);
  }
}
