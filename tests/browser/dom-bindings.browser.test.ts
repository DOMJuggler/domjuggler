import { describe, expect, test, vi } from 'vitest';
import { effect, onCleanup, signal } from '../../src/core/index.js';
import {
  attr,
  classList,
  enhance,
  mount,
  on,
  prop,
  style,
  text,
} from '../../src/dom/index.js';
import { setHTML } from './helpers.js';

describe('DOM bindings', () => {
  test('text bindings update from accessors and stop after scope cleanup', () => {
    const root = document.createElement('main');
    const label = document.createElement('span');
    const [count, setCount] = signal(0);

    root.append(label);

    const cleanup = enhance(root, () => {
      text(label, () => `Count: ${count()}`);
    });

    expect(label.textContent).toBe('Count: 0');

    setCount(1);
    expect(label.textContent).toBe('Count: 1');

    cleanup();
    setCount(2);
    expect(label.textContent).toBe('Count: 1');
  });

  test('text normalises static and reactive nullish values to empty text', () => {
    const staticLabel = document.createElement('span');
    const reactiveLabel = document.createElement('span');
    const [value, setValue] = signal<unknown>('Ready');

    text(staticLabel, null);
    const cleanup = text(reactiveLabel, value);

    expect(staticLabel.textContent).toBe('');
    expect(staticLabel.childNodes).toHaveLength(0);
    expect(reactiveLabel.textContent).toBe('Ready');

    setValue(null);
    expect(reactiveLabel.textContent).toBe('');
    expect(reactiveLabel.childNodes).toHaveLength(0);

    setValue('Again');
    setValue(undefined);
    expect(reactiveLabel.textContent).toBe('');
    expect(reactiveLabel.childNodes).toHaveLength(0);

    cleanup();
  });

  test('attribute bindings set and remove attributes from accessors', () => {
    const root = document.createElement('main');
    const button = document.createElement('button');
    const [disabled, setDisabled] = signal<unknown>(false);
    const [label, setLabel] = signal('Save');

    root.append(button);

    const cleanup = enhance(root, () => {
      attr(button, 'disabled', disabled);
      attr(button, 'aria-label', label);
    });

    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.getAttribute('aria-label')).toBe('Save');

    setDisabled(true);
    setLabel('Saved');

    expect(button.getAttribute('disabled')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Saved');

    setDisabled(false);
    expect(button.hasAttribute('disabled')).toBe(false);

    setDisabled(null);
    expect(button.hasAttribute('disabled')).toBe(false);

    setDisabled(true);
    expect(button.hasAttribute('disabled')).toBe(true);

    cleanup();
    setDisabled(undefined);
    setLabel('Ignored');

    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('aria-label')).toBe('Saved');
  });

  test('property bindings accept DOM element properties naturally', () => {
    const root = document.createElement('main');
    const input = document.createElement('input');
    const [value, setValue] = signal('hello');
    const [checked, setChecked] = signal(false);

    input.type = 'checkbox';
    root.append(input);

    enhance(root, () => {
      prop(input, 'value', value);
      prop(input, 'checked', checked);
    });

    expect(input.value).toBe('hello');
    expect(input.checked).toBe(false);

    setValue('world');
    setChecked(true);

    expect(input.value).toBe('world');
    expect(input.checked).toBe(true);
  });

  test('class bindings preserve unrelated classes for every input shape', () => {
    const root = document.createElement('main');
    const panel = document.createElement('section');
    const [classes, setClasses] = signal<
      string | readonly string[] | Record<string, boolean>
    >({
      'is-closed': true,
      'is-open': false,
    });

    panel.className = 'ssr third-party';
    root.append(panel);

    enhance(root, () => {
      classList(panel, classes);
    });

    expect([...panel.classList].sort()).toEqual([
      'is-closed',
      'ssr',
      'third-party',
    ]);

    setClasses('is-open from-string');

    expect([...panel.classList].sort()).toEqual([
      'from-string',
      'is-open',
      'ssr',
      'third-party',
    ]);

    setClasses(['from-array', 'is-open']);

    expect([...panel.classList].sort()).toEqual([
      'from-array',
      'is-open',
      'ssr',
      'third-party',
    ]);

    setClasses({
      'from-array': false,
      'is-closed': true,
      'is-open': false,
    });

    expect([...panel.classList].sort()).toEqual([
      'is-closed',
      'ssr',
      'third-party',
    ]);
  });

  test('class object keys split on whitespace like the other shapes', () => {
    const root = document.createElement('main');
    const panel = document.createElement('section');
    const [open, setOpen] = signal(true);

    panel.className = 'ssr';
    root.append(panel);

    enhance(root, () => {
      // A multi-token key would reach DOMTokenList.toggle() unsplit and throw
      // InvalidCharacterError for both truthy and falsy values.
      classList(panel, () => ({ 'is-open from-object': open() }));
    });

    expect([...panel.classList].sort()).toEqual([
      'from-object',
      'is-open',
      'ssr',
    ]);

    // A binding that survives the update proves the effect stayed alive: a
    // throw here would kill it and freeze the element at its last classes.
    setOpen(false);

    expect([...panel.classList].sort()).toEqual(['ssr']);

    setOpen(true);

    expect([...panel.classList].sort()).toEqual([
      'from-object',
      'is-open',
      'ssr',
    ]);
  });

  test('class object keys tolerate empty and padded tokens', () => {
    const panel = document.createElement('section');

    panel.className = 'ssr';

    classList(panel, { '': true, '  spaced   out  ': true });

    expect([...panel.classList].sort()).toEqual(['out', 'spaced', 'ssr']);
  });

  test('a later class object key overrides an earlier split key', () => {
    const panel = document.createElement('section');

    classList(panel, { 'btn btn-primary': true, 'btn-primary': false });

    expect([...panel.classList].sort()).toEqual(['btn']);

    classList(panel, { 'btn-primary': false, 'btn btn-primary': true });

    expect([...panel.classList].sort()).toEqual(['btn', 'btn-primary']);
  });

  test('style object bindings update controlled properties', () => {
    const root = document.createElement('main');
    const panel = document.createElement('section');
    const [open, setOpen] = signal(false);

    panel.style.width = '10px';
    root.append(panel);

    enhance(root, () => {
      style(panel, () =>
        open()
          ? { '--state': 'open', color: 'green', opacity: 1 }
          : { '--state': 'closed', opacity: 0 },
      );
    });

    expect(panel.style.width).toBe('10px');
    expect(panel.style.opacity).toBe('0');
    expect(panel.style.color).toBe('');
    expect(panel.style.getPropertyValue('--state')).toBe('closed');

    setOpen(true);

    expect(panel.style.width).toBe('10px');
    expect(panel.style.opacity).toBe('1');
    expect(panel.style.color).toBe('green');
    expect(panel.style.getPropertyValue('--state')).toBe('open');

    setOpen(false);

    expect(panel.style.width).toBe('10px');
    expect(panel.style.opacity).toBe('0');
    expect(panel.style.color).toBe('');
    expect(panel.style.getPropertyValue('--state')).toBe('closed');
  });

  test('style object bindings ignore CSSOM members', () => {
    const root = document.createElement('main');
    const panel = document.createElement('section');

    panel.style.color = 'red';
    panel.style.width = '10px';
    root.append(panel);

    enhance(root, () => {
      style(panel, {
        0: 'blue',
        backgroundColor: 'blue',
        cssText: 'opacity: 0.5',
        length: 0,
        setProperty: 'not a declaration',
      });
    });

    expect(panel.style.color).toBe('red');
    expect(panel.style.width).toBe('10px');
    expect(panel.style.backgroundColor).toBe('blue');
    expect(panel.style.opacity).toBe('');
    expect(typeof panel.style.setProperty).toBe('function');
  });

  test('style bindings patch kebab-case properties and stop after cleanup', () => {
    const root = document.createElement('main');
    const panel = document.createElement('section');
    const [styles, setStyles] = signal<Record<string, string | number | null>>({
      '--state': 'loading',
      color: 'red',
    });

    panel.style.width = '10px';
    root.append(panel);

    const cleanup = enhance(root, () => {
      style(panel, styles);
    });

    expect(panel.style.width).toBe('10px');
    expect(panel.style.color).toBe('red');
    expect(panel.style.getPropertyValue('--state')).toBe('loading');

    setStyles({
      '--state': null,
      'font-size': '14px',
      color: 'blue',
    });

    expect(panel.style.width).toBe('10px');
    expect(panel.style.color).toBe('blue');
    expect(panel.style.fontSize).toBe('14px');
    expect(panel.style.getPropertyValue('--state')).toBe('');

    cleanup();
    setStyles({ color: 'green', 'font-size': '16px' });

    expect(panel.style.color).toBe('blue');
    expect(panel.style.fontSize).toBe('14px');
  });

  test('prop treats direct functions as accessors and () => handler as a value', () => {
    const root = document.createElement('main');
    const host = document.createElement('section') as HTMLElement & {
      computed?: string;
      onSelect?: (() => string) | null;
    };
    const first = (): string => 'first';
    const second = (): string => 'second';
    const [handler, setHandler] = signal<() => string>(first);

    root.append(host);

    enhance(root, () => {
      // A direct function is an accessor: its return value is assigned.
      prop(host, 'computed', () => `is-${handler()()}`);

      // A function value needs the accessor wrapper; reading the signal
      // inside it keeps the assignment reactive.
      prop(host, 'onSelect', () => handler());
    });

    expect(host.computed).toBe('is-first');
    expect(host.onSelect).toBe(first);
    expect(host.onSelect?.()).toBe('first');

    setHandler(() => second);

    expect(host.computed).toBe('is-second');
    expect(host.onSelect).toBe(second);
  });

  // Binding writes run untracked: a property setter may read signals of its
  // own, and those reads must never become dependencies — of the binding
  // itself, or, for a static value, of whatever computation creates it. The
  // two value shapes take separate paths through the binding, so each has its
  // own test.
  test('an accessor binding does not track reads made by its write', () => {
    const [value] = signal(1);
    const [setterInput, setSetterInput] = signal(0);
    let evaluations = 0;
    const host = {
      set current(_next: number) {
        setterInput();
      },
    };

    const stop = prop(host, 'current', () => {
      evaluations += 1;
      return value();
    });

    setSetterInput(1);
    expect(evaluations).toBe(1);

    stop();
  });

  test('a static binding does not track reads made by its write', () => {
    const [setterInput, setSetterInput] = signal(0);
    let outerRuns = 0;
    const host = {
      set current(_next: number) {
        setterInput();
      },
    };

    const stop = effect(() => {
      outerRuns += 1;
      prop(host, 'current', 1);
    });

    setSetterInput(1);
    expect(outerRuns).toBe(1);

    stop();
  });

  test('binding helpers can be disposed directly outside enhance scopes', () => {
    const label = document.createElement('span');
    const [count, setCount] = signal(0);

    const cleanup = text(label, count);

    expect(label.textContent).toBe('0');

    setCount(1);
    expect(label.textContent).toBe('1');

    cleanup();
    setCount(2);

    expect(label.textContent).toBe('1');
  });

  test('binding cleanups are safe after owner scope cleanup', () => {
    const root = document.createElement('main');
    const label = document.createElement('span');
    const [count, setCount] = signal(0);
    let bindingCleanup: () => void = () => {
      throw new Error('Binding cleanup was not assigned.');
    };

    root.append(label);

    const scopeCleanup = enhance(root, () => {
      bindingCleanup = text(label, count);
    });

    setCount(1);
    expect(label.textContent).toBe('1');

    scopeCleanup();
    bindingCleanup();
    bindingCleanup();
    setCount(2);

    expect(label.textContent).toBe('1');
  });

  test('enhance cleanup is idempotent and disposes manual resources once', () => {
    const root = document.createElement('main');
    const calls: string[] = [];

    const cleanup = enhance(root, () => {
      onCleanup(() => {
        calls.push('manual cleanup');
      });

      return () => {
        calls.push('setup cleanup');
      };
    });

    cleanup();
    cleanup();

    expect(calls).toEqual(['setup cleanup', 'manual cleanup']);
  });

  test('enhance setup cleanup runs in a neutral context', () => {
    const root = document.createElement('main');
    const [disposeNow, setDisposeNow] = signal(false);
    const [cleanupOnly, setCleanupOnly] = signal(0);
    let effectRuns = 0;
    let nestedCleanups = 0;

    const cleanup = enhance(root, () => () => {
      cleanupOnly();
      onCleanup(() => {
        nestedCleanups += 1;
      });
    });

    const stop = effect(() => {
      effectRuns += 1;

      if (disposeNow()) {
        cleanup();
      }
    });

    setDisposeNow(true);
    expect(effectRuns).toBe(2);

    setCleanupOnly(1);
    expect(effectRuns).toBe(2);

    stop();
    expect(nestedCleanups).toBe(0);
  });

  test('parent disposal owns a nested enhance setup cleanup exactly once', () => {
    const outer = document.createElement('main');
    const inner = document.createElement('section');
    const calls: string[] = [];
    let disposeInner!: () => void;

    outer.append(inner);

    const disposeOuter = enhance(outer, () => {
      disposeInner = enhance(inner, () => {
        onCleanup(() => {
          calls.push('inner owner cleanup');
        });

        return () => {
          calls.push('inner setup cleanup');
        };
      });

      onCleanup(() => {
        calls.push('outer cleanup');
      });
    });

    disposeOuter();
    disposeInner();

    expect(calls).toEqual([
      'inner setup cleanup',
      'inner owner cleanup',
      'outer cleanup',
    ]);
  });

  // The setup-returned cleanup is an ordinary owned registration, so the scope
  // has exactly one teardown order. An earlier design ran it ahead of owned
  // children on the explicit-handle path only, which made a setup cleanup that
  // touched owned work behave differently depending on who disposed the scope.
  test('enhance tears down in one order whichever path disposes it', () => {
    const buildScope = (calls: string[]): (() => void) =>
      enhance(document.createElement('main'), () => {
        effect(() => {
          onCleanup(() => {
            calls.push('owned child cleanup');
          });
        });

        onCleanup(() => {
          calls.push('setup registration');
        });

        return () => {
          calls.push('setup cleanup');
        };
      });

    const direct: string[] = [];
    buildScope(direct)();

    const enclosing: string[] = [];
    const disposeOuter = enhance(document.createElement('section'), () => {
      buildScope(enclosing);
    });
    disposeOuter();

    const order = [
      'owned child cleanup',
      'setup cleanup',
      'setup registration',
    ];

    expect(direct).toEqual(order);
    expect(enclosing).toEqual(order);
  });

  test('a throwing owned cleanup outranks a throwing setup cleanup', () => {
    const buildScope = (calls: string[]): (() => void) =>
      enhance(document.createElement('main'), () => {
        effect(() => {
          onCleanup(() => {
            calls.push('owned child cleanup');
            throw new Error('child cleanup failed');
          });
        });

        return () => {
          calls.push('setup cleanup');
          throw new Error('setup cleanup failed');
        };
      });

    // Owned children run first, so theirs is the first error captured. The
    // setup cleanup still runs — teardown is best-effort — but its error is
    // dropped in favour of the one already held.
    const direct: string[] = [];
    const disposeDirect = buildScope(direct);

    expect(() => disposeDirect()).toThrow('child cleanup failed');
    expect(direct).toEqual(['owned child cleanup', 'setup cleanup']);
    expect(() => disposeDirect()).not.toThrow();

    const enclosing: string[] = [];
    const disposeOuter = enhance(document.createElement('section'), () => {
      buildScope(enclosing);
    });

    expect(() => disposeOuter()).toThrow('child cleanup failed');
    expect(enclosing).toEqual(['owned child cleanup', 'setup cleanup']);
  });

  test('an explicitly disposed nested mount stays cleaned when its parent disposes', () => {
    const outer = document.createElement('main');
    const inner = document.createElement('section');
    const calls: string[] = [];
    let disposeInner!: () => void;

    outer.append(inner);

    const disposeOuter = enhance(outer, () => {
      disposeInner = mount(inner, () => {
        onCleanup(() => {
          calls.push('inner owner cleanup');
        });

        return () => {
          calls.push('inner setup cleanup');
        };
      });

      onCleanup(() => {
        calls.push('outer cleanup');
      });
    });

    disposeInner();
    disposeOuter();
    disposeInner();

    expect(calls).toEqual([
      'inner setup cleanup',
      'inner owner cleanup',
      'outer cleanup',
    ]);
  });

  test('enhance cleanup still disposes owner when setup cleanup throws', () => {
    const root = document.createElement('main');
    const label = document.createElement('span');
    const [count, setCount] = signal(0);

    root.append(label);

    const cleanup = enhance(root, () => {
      text(label, count);

      return () => {
        throw new Error('setup cleanup failed');
      };
    });

    expect(label.textContent).toBe('0');
    expect(() => cleanup()).toThrow('setup cleanup failed');

    setCount(1);
    expect(label.textContent).toBe('0');
    expect(() => cleanup()).not.toThrow();
  });

  test('enhance rethrows a cleanup that throws undefined and still disposes', () => {
    const root = document.createElement('main');
    const label = document.createElement('span');
    const [count, setCount] = signal(0);

    root.append(label);

    const cleanup = enhance(root, () => {
      text(label, count);

      return () => {
        // A thrown `undefined` must stay distinct from "no error", so the
        // scope's owner rethrows it instead of silently swallowing the
        // failure. The shared error sink's side of the same rule is pinned by
        // each() teardown in regions.browser.test.ts.
        throw undefined;
      };
    });

    expect(label.textContent).toBe('0');

    // toThrow() cannot tell a thrown `undefined` from "did not throw", so
    // capture manually and assert the catch block actually ran.
    let threw = false;
    let caught: unknown = 'sentinel';

    try {
      cleanup();
    } catch (error) {
      threw = true;
      caught = error;
    }

    expect(threw).toBe(true);
    expect(caught).toBeUndefined();

    // The owner is still disposed despite the throwing cleanup: the text
    // binding no longer reacts.
    setCount(1);
    expect(label.textContent).toBe('0');
  });

  test('Promise-returning enhance setup fails and disposes created bindings', () => {
    const root = document.createElement('main');
    const label = document.createElement('span');
    const [count, setCount] = signal(0);

    root.append(label);

    const hiddenPromise = ((scope: HTMLElement) => {
      text(scope.querySelector('span') as HTMLSpanElement, count);
      return Promise.resolve();
    }) as (scope: HTMLElement) => void;

    expect(() => enhance(root, hiddenPromise)).toThrow(
      'enhance()/mount() setup callback must be synchronous',
    );

    setCount(1);
    expect(label.textContent).toBe('0');
  });

  test('onCleanup timer pattern clears intervals when enhance scope disposes', () => {
    vi.useFakeTimers();

    try {
      const root = document.createElement('main');
      let ticks = 0;

      const cleanup = enhance(root, () => {
        const intervalId = window.setInterval(() => {
          ticks += 1;
        }, 100);

        onCleanup(() => {
          window.clearInterval(intervalId);
        });
      });

      vi.advanceTimersByTime(250);
      expect(ticks).toBe(2);

      cleanup();
      vi.advanceTimersByTime(500);

      expect(ticks).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test('repeated enhance/dispose cycles do not leave reactive subscribers alive', () => {
    const [count, setCount] = signal(0);
    let runs = 0;

    for (let index = 0; index < 100; index += 1) {
      const cleanup = enhance(document.createElement('main'), () => {
        effect(() => {
          count();
          runs += 1;
        });
      });

      cleanup();
    }

    const runsAfterSetup = runs;

    setCount(1);

    expect(runs).toBe(runsAfterSetup);
  });

  test('event listeners are owned by enhance scopes', () => {
    const root = document.createElement('main');
    const button = document.createElement('button');
    let clicks = 0;

    root.append(button);

    const cleanup = enhance(root, () => {
      on(button, 'click', () => {
        clicks += 1;
      });
    });

    button.click();
    expect(clicks).toBe(1);

    cleanup();
    cleanup();
    button.click();

    expect(clicks).toBe(1);
  });

  test('event listener cleanups can still be used directly', () => {
    const button = document.createElement('button');
    let clicks = 0;

    const cleanup = on(button, 'click', () => {
      clicks += 1;
    });

    button.click();
    expect(clicks).toBe(1);

    cleanup();
    button.click();

    expect(clicks).toBe(1);
  });

  test('event cleanup snapshots capture when options are mutable', () => {
    const button = document.createElement('button');
    const options: AddEventListenerOptions = { capture: false };
    let clicks = 0;

    const cleanup = on(
      button,
      'click',
      () => {
        clicks += 1;
      },
      options,
    );

    options.capture = true;
    cleanup();
    button.click();

    expect(clicks).toBe(0);
  });

  test('event cleanup accepts the boolean capture shorthand', () => {
    const parent = document.createElement('div');
    const button = document.createElement('button');
    let capturedClicks = 0;

    parent.append(button);

    const cleanup = on(
      parent,
      'click',
      () => {
        capturedClicks += 1;
      },
      true,
    );

    button.click();
    expect(capturedClicks).toBe(1);

    cleanup();
    button.click();

    expect(capturedClicks).toBe(1);
  });

  test('mount clears existing children before setup while enhance preserves them', () => {
    const enhanced = document.createElement('main');
    const mounted = document.createElement('main');

    setHTML(enhanced, '<p>SSR</p>');
    setHTML(mounted, '<p>SSR</p>');

    const enhanceCleanup = enhance(enhanced, (root) => {
      root.append(document.createElement('button'));
    });

    const mountCleanup = mount(mounted, (root) => {
      expect(root.childElementCount).toBe(0);
      root.append(document.createElement('button'));
    });

    expect(enhanced.querySelector('p')?.textContent).toBe('SSR');
    expect(enhanced.querySelector('button')).not.toBeNull();
    expect(mounted.querySelector('p')).toBeNull();
    expect(mounted.querySelector('button')).not.toBeNull();

    enhanceCleanup();
    mountCleanup();
  });

  test('mount clears children synchronously and does not restore them after setup errors', () => {
    const root = document.createElement('main');

    setHTML(root, '<p>SSR</p>');

    expect(() => {
      mount(root, () => {
        expect(root.childElementCount).toBe(0);
        throw new Error('mount setup failed');
      });
    }).toThrow('mount setup failed');

    expect(root.childElementCount).toBe(0);
  });

  test('Promise-returning mount setup fails after clearing and disposes ownership', () => {
    const root = document.createElement('main');
    let cleanups = 0;

    setHTML(root, '<p>SSR</p>');

    const hiddenPromise = (() => {
      onCleanup(() => {
        cleanups += 1;
      });
      return Promise.resolve();
    }) as () => void;

    expect(() => mount(root, hiddenPromise)).toThrow(
      'enhance()/mount() setup callback must be synchronous',
    );

    expect(root.childNodes.length).toBe(0);
    expect(cleanups).toBe(1);
  });

  test('mount cleanup is idempotent', () => {
    const root = document.createElement('main');
    const calls: string[] = [];

    const cleanup = mount(root, () => {
      onCleanup(() => {
        calls.push('owner cleanup');
      });

      return () => {
        calls.push('setup cleanup');
      };
    });

    cleanup();
    cleanup();

    expect(calls).toEqual(['setup cleanup', 'owner cleanup']);
  });

  test('mount cleanup leaves current DOM in place but inert', () => {
    const root = document.createElement('main');
    const label = document.createElement('span');
    const [count, setCount] = signal(0);

    const cleanup = mount(root, (scope) => {
      scope.append(label);
      text(label, count);
    });

    expect(root.contains(label)).toBe(true);
    expect(label.textContent).toBe('0');

    cleanup();
    setCount(1);

    expect(root.contains(label)).toBe(true);
    expect(label.textContent).toBe('0');
  });
});
