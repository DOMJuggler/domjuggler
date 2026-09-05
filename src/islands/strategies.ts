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
  // Platform cancellation is not uniformly synchronous. IntersectionObserver
  // keeps already-queued entries after disconnect() — the spec empties the
  // observation targets, not the queue — so Firefox and WebKit can still
  // deliver a callback for a schedule that was just cancelled. A late delivery
  // is not harmless: it joins the generation the cancelling caller adopted and
  // attaches a second error reporter to it, so one failure reaches onError
  // twice. Gate every strategy behind one flag so load() runs at most once and
  // never after cancellation. `scheduleTask` already guards itself the same way.
  let cancelled = false;

  const activate = (): void => {
    if (cancelled) {
      return;
    }

    cancelled = true;
    load();
  };

  // Every returned cleanup closes the gate before tearing down its platform
  // resource, so cancellation holds even where teardown cannot be trusted to.
  const cancelWith = (teardown: () => void): Cleanup => {
    return () => {
      cancelled = true;
      teardown();
    };
  };

  switch (strategy) {
    // Hydrate when the browser is idle, minimising impact on input latency.
    case 'idle': {
      if ('requestIdleCallback' in globalThis) {
        const id = globalThis.requestIdleCallback(
          activate,
          idleTimeout === undefined ? undefined : { timeout: idleTimeout },
        );

        return cancelWith(() => {
          globalThis.cancelIdleCallback(id);
        });
      }

      // Fallback for environments without requestIdleCallback.
      const timeoutId = globalThis.setTimeout(activate, 1);
      return cancelWith(() => {
        globalThis.clearTimeout(timeoutId);
      });
    }

    // Hydrate when the element becomes visible in the viewport.
    case 'visible': {
      // If IntersectionObserver is unavailable, fall back to a scheduled load.
      // Scheduling (rather than calling load() synchronously) keeps activation
      // cancelable and lets the caller register bookkeeping before it fires.
      if (!('IntersectionObserver' in globalThis)) {
        return cancelWith(scheduleTask(activate));
      }

      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            observer.disconnect();
            activate();
          }
        },
        visibleRootMargin === undefined
          ? undefined
          : { rootMargin: visibleRootMargin },
      );

      observer.observe(element);

      return cancelWith(() => {
        observer.disconnect();
      });
    }

    // Hydrate when a CSS media query starts matching.
    case 'media': {
      if (!mediaQuery?.trim()) {
        throw new Error(
          'The "media" island activation strategy requires a non-empty media query.',
        );
      }

      const media = globalThis.matchMedia(mediaQuery);

      // Already matches — schedule a load.
      if (media.matches) {
        return cancelWith(scheduleTask(activate));
      }

      // Listen for the query to start matching.
      const handleChange = (event: MediaQueryListEvent): void => {
        if (event.matches) {
          media.removeEventListener('change', handleChange);
          activate();
        }
      };

      media.addEventListener('change', handleChange);

      return cancelWith(() => {
        media.removeEventListener('change', handleChange);
      });
    }

    // 'load' schedules on the microtask queue for near-immediate
    // hydration while still allowing cancellation.
    case 'load':
      return cancelWith(scheduleTask(activate));

    default:
      throw new TypeError('Unknown island activation strategy.');
  }
}
