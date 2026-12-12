import { describe, expect, test } from 'vitest';
import {
  batch,
  effect,
  memo,
  onCleanup,
  root,
  signal,
} from '../../src/core/index.js';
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

  test('text writes static values and normalises nullish values to empty text', () => {
    const staticLabel = document.createElement('span');
    const staticNullLabel = document.createElement('span');
    const reactiveLabel = document.createElement('span');
    const [value, setValue] = signal<unknown>('Ready');

    // Seeded, so clearing to empty text is an observable write rather than the
    // element's initial state.
    staticNullLabel.textContent = 'SSR';

    text(staticLabel, 'domjuggler');
    text(staticNullLabel, null);
    const cleanup = text(reactiveLabel, value);

    expect(staticLabel.textContent).toBe('domjuggler');
    expect(staticNullLabel.textContent).toBe('');
    expect(staticNullLabel.childNodes).toHaveLength(0);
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
    setDisabled(undefined);
    expect(button.hasAttribute('disabled')).toBe(false);

    // Only false, null, and undefined remove: other falsy values are written.
    setDisabled(0);
    expect(button.getAttribute('disabled')).toBe('0');
    setDisabled('');
    expect(button.getAttribute('disabled')).toBe('');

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

    // An unsplit key would throw here too, out of setOpen(), and leave the
    // element at its last classes.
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

  // Inline style is not an HTML-only feature. Passing these elements with no
  // cast is part of what this pins: the signature has to admit them.
  test('style bindings patch SVG and MathML elements', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const bar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    const fraction = document.createElementNS(
      'http://www.w3.org/1998/Math/MathML',
      'mfrac',
    );
    const [fill, setFill] = signal('red');
    const [strokeWidth, setStrokeWidth] = signal<string | null>('3px');

    bar.style.opacity = '0.5';
    svg.append(bar);

    const cleanup = enhance(svg, () => {
      style(bar, () => ({
        '--accent': fill(),
        fill: fill(),
        'stroke-width': strokeWidth(),
      }));
      style(fraction, () => ({ color: fill() }));
    });

    expect(bar.style.opacity).toBe('0.5');
    expect(bar.style.fill).toBe('red');
    expect(bar.style.strokeWidth).toBe('3px');
    expect(bar.style.getPropertyValue('--accent')).toBe('red');
    expect(fraction.style.color).toBe('red');

    setFill('blue');
    setStrokeWidth(null);

    expect(bar.style.opacity).toBe('0.5');
    expect(bar.style.fill).toBe('blue');
    expect(bar.style.strokeWidth).toBe('');
    expect(bar.style.getPropertyValue('--accent')).toBe('blue');
    expect(fraction.style.color).toBe('blue');

    cleanup();
    setFill('green');

    expect(bar.style.fill).toBe('blue');
    expect(fraction.style.color).toBe('blue');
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

  // A binding's write also runs outside any scope. A custom element's setter
  // may start a scope of its own there, which neither the binding, disposing
  // what it owns each time it runs, nor an effect around a static binding may
  // take over. Each value shape has its own test, as above.
  test("a custom element's scope started in a setter survives its binding running again", () => {
    const [label, setLabel] = signal('a');
    const [count, setCount] = signal(0);

    class LazyLabel extends HTMLElement {
      stop: (() => void) | undefined;
      readonly #label = signal('');

      set label(value: string) {
        this.#label[1](value);
        // The first write starts the scope, and later writes keep it.
        this.stop ??= enhance(this, () => {
          text(this, () => `${this.#label[0]()}:${count()}`);
        });
      }
    }

    customElements.define('bindings-lazy-label', LazyLabel);

    const node = document.createElement('bindings-lazy-label') as LazyLabel;
    const stop = prop(node, 'label', label);

    setLabel('b'); // the binding runs again and sets the property again
    setCount(1);
    expect(node.textContent).toBe('b:1');

    stop();
    node.stop?.();
  });

  test("a custom element's scope started in a setter survives the effect around a static binding running again", () => {
    const [label, setLabel] = signal('a');
    const [count, setCount] = signal(0);

    class StaticLazyLabel extends HTMLElement {
      stop: (() => void) | undefined;
      readonly #label = signal('');

      set label(value: string) {
        this.#label[1](value);
        this.stop ??= enhance(this, () => {
          text(this, () => `${this.#label[0]()}:${count()}`);
        });
      }
    }

    customElements.define('bindings-static-lazy-label', StaticLazyLabel);

    const node = document.createElement(
      'bindings-static-lazy-label',
    ) as StaticLazyLabel;
    const stop = effect(() => {
      prop(node, 'label', label()); // a static write, made again on every run
    });

    setLabel('b');
    setCount(1);
    expect(node.textContent).toBe('b:1');

    stop();
    node.stop?.();
  });

  test('a throwing accessor fails the write, and a first-run throw fails the call', () => {
    const [name, setName] = signal<string | null>('Ada');
    const checkedName = () => {
      const current = name();

      if (current === null) {
        throw new Error('no name');
      }

      return current;
    };
    const label = document.createElement('span');

    text(label, checkedName);

    expect(() => setName(null)).toThrow('no name');
    expect(label.textContent).toBe('Ada');

    // Throwing on its first run, the binding never returns a cleanup, so it
    // must not stay behind.
    const late = document.createElement('span');
    late.textContent = 'server';

    expect(() => text(late, checkedName)).toThrow('no name');

    setName('Grace');
    expect(late.textContent).toBe('server');
  });

  test('a binding whose accessor throws on an update recovers with its data', () => {
    const [count, setCount] = signal(1);
    const checked = () => {
      const value = count();

      if (value < 0) {
        throw new Error(`negative: ${value}`);
      }

      return value;
    };
    const valid = memo(checked);
    const plusOne = memo(() => valid() + 1);
    const timesTen = memo(() => valid() * 10);
    const both = memo(() => `${plusOne()}/${timesTen()}`);
    const direct = document.createElement('span');
    const throughMemo = document.createElement('span');
    const throughDiamond = document.createElement('span');

    text(direct, checked);
    text(throughMemo, valid);
    text(throughDiamond, both);

    // Every write while the data is bad throws; the text keeps its last value.
    expect(() => setCount(-1)).toThrow('negative: -1');
    expect(() => setCount(-2)).toThrow('negative: -2');
    expect(direct.textContent).toBe('1');
    expect(throughMemo.textContent).toBe('1');
    expect(throughDiamond.textContent).toBe('2/10');

    setCount(5);
    expect(direct.textContent).toBe('5');
    expect(throughMemo.textContent).toBe('5');
    expect(throughDiamond.textContent).toBe('6/50');
  });

  // A failed run has already read the new value of every source it reached,
  // while the element still shows the run before it. When the memo that threw
  // recovers to its old value, no source version changes, so only a full rerun
  // shows the source that changed in between.
  test('a binding recovers with its data when a memo returns to its pre-error value', () => {
    const [name, setName] = signal('Ada');
    const [input, setInput] = signal('12');
    const amount = memo(() => {
      const value = Number(input());

      if (Number.isNaN(value)) {
        throw new Error('not a number');
      }

      return value;
    });
    const label = document.createElement('span');

    text(label, () => `${name()} owes ${amount()}`);

    expect(() => setInput('12x')).toThrow('not a number');
    expect(() => setName('Grace')).toThrow('not a number');
    expect(label.textContent).toBe('Ada owes 12');

    setInput('12'); // amount recovers to 12, its value before the error
    expect(label.textContent).toBe('Grace owes 12');

    // The same, with both writes in one batch.
    expect(() =>
      batch(() => {
        setName('Linus');
        setInput('oops');
      }),
    ).toThrow('not a number');
    setInput('12');
    expect(label.textContent).toBe('Linus owes 12');
  });

  test('a binding whose write throws applies the next value', () => {
    const [label, setLabel] = signal('ok');
    const written: string[] = [];
    const host = {
      set label(next: string) {
        if (next === 'bad') {
          throw new Error('rejected');
        }

        written.push(next);
      },
    };

    prop(host, 'label', label);

    expect(() => setLabel('bad')).toThrow('rejected');

    setLabel('fine');
    expect(written).toEqual(['ok', 'fine']);
  });

  test('a binding whose failed write changes its own signal applies the new value', () => {
    const [label, setLabel] = signal('ok');
    const written: string[] = [];
    const host = {
      set label(next: string) {
        if (next === 'bad') {
          setLabel('fallback'); // queues this binding again before it throws
          throw new Error('rejected');
        }

        written.push(next);
      },
    };

    prop(host, 'label', label);

    expect(() => setLabel('bad')).toThrow('rejected');
    expect(written).toEqual(['ok', 'fallback']);
  });

  test('a style binding whose write throws keeps its last styles', () => {
    const panel = document.createElement('section');
    const [styles, setStyles] = signal<Record<string, string>>({
      backgroundColor: 'blue',
      color: 'black',
    });
    const unprintable = Object.create(null); // String() throws on it

    style(panel, styles);

    expect(() =>
      setStyles({ borderColor: 'green', color: unprintable }),
    ).toThrow(TypeError);
    expect(panel.style.backgroundColor).toBe('blue');
    expect(panel.style.color).toBe('black');
    expect(panel.style.borderColor).toBe('');

    setStyles({ color: 'red' });
    expect(panel.style.backgroundColor).toBe('');
    expect(panel.style.color).toBe('red');
    expect(panel.style.borderColor).toBe('');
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

  // The helpers share one binding path today, but each returns its own handle
  // and creates its own binding, so both disposal routes are pinned per helper:
  // one helper handing back a dead handle, or binding outside its owner, would
  // break only that helper.
  test('every binding helper stops through its own returned cleanup', () => {
    const [n, setN] = signal(0);
    let reads = 0;
    const track = (): number => {
      reads += 1;
      return n();
    };
    const label = document.createElement('span');
    const box = document.createElement('section');
    const input = document.createElement('input');

    const cleanups = [
      text(label, () => String(track())),
      attr(box, 'data-n', () => String(track())),
      prop(input, 'value', () => String(track())),
      classList(box, () => ({ on: track() > 0 })),
      style(box, () => ({ opacity: track() > 0 ? 1 : 0 })),
    ];

    for (const cleanup of cleanups) {
      cleanup();
    }

    const before = reads;
    setN(1);

    expect(reads).toBe(before);
  });

  test('every binding helper stops when its owner scope is disposed', () => {
    const [n, setN] = signal(0);
    let reads = 0;
    const track = (): number => {
      reads += 1;
      return n();
    };
    const host = document.createElement('div');
    const label = document.createElement('span');
    const box = document.createElement('section');
    const input = document.createElement('input');

    host.append(label, box, input);

    const dispose = enhance(host, () => {
      text(label, () => String(track()));
      attr(box, 'data-n', () => String(track()));
      prop(input, 'value', () => String(track()));
      classList(box, () => ({ on: track() > 0 }));
      style(box, () => ({ opacity: track() > 0 ? 1 : 0 }));
    });

    dispose();

    const before = reads;
    setN(1);

    expect(reads).toBe(before);
  });

  test('a binding whose accessor disposes its scope writes nothing after the teardown', () => {
    const [status, setStatus] = signal('open');
    const label = document.createElement('span');
    let dispose = (): void => {};

    dispose = enhance(label, () => {
      text(label, () => {
        const next = status();

        if (next === 'closing') {
          dispose();
        }

        return next;
      });

      onCleanup(() => {
        label.textContent = 'Closed';
      });
    });

    expect(label.textContent).toBe('open');

    // The scope's cleanup restores the label; the binding must not undo it.
    setStatus('closing');
    expect(label.textContent).toBe('Closed');

    setStatus('open');
    expect(label.textContent).toBe('Closed');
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

  // effect() already runs a cleanup returned after its owner closed during the
  // run. A setup cleanup follows the same rule instead of failing to register
  // on the disposed scope and being lost.
  test('a setup cleanup runs once when setup disposes an enclosing scope', () => {
    const calls: string[] = [];

    root((dispose) => {
      enhance(document.createElement('main'), () => {
        dispose(); // closes the enclosing root, and this scope with it
        return () => {
          calls.push('enhance setup cleanup');
        };
      });
    });

    const disposeOuter = root((dispose) => {
      mount(document.createElement('section'), () => {
        dispose();
        return () => {
          calls.push('mount setup cleanup');
        };
      });

      return dispose;
    });
    disposeOuter(); // already disposed: the cleanup does not run again

    expect(calls).toEqual(['enhance setup cleanup', 'mount setup cleanup']);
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
    let registeredCleanups = 0;

    root.append(label);

    const cleanup = enhance(root, () => {
      text(label, count);

      // Runs after the setup cleanup, so it is skipped if the owner stops
      // running its remaining cleanups at the throw below.
      onCleanup(() => {
        registeredCleanups += 1;
      });

      return () => {
        throw new Error('setup cleanup failed');
      };
    });

    expect(label.textContent).toBe('0');
    expect(() => cleanup()).toThrow('setup cleanup failed');
    expect(registeredCleanups).toBe(1);

    setCount(1);
    expect(label.textContent).toBe('0');
    expect(() => cleanup()).not.toThrow();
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

  test('event cleanup removes the listener whatever its options do after registration', () => {
    const button = document.createElement('button');
    let clicks = 0;
    const count = (): void => {
      clicks += 1;
    };

    // Changed by the caller after registration.
    const mutable: AddEventListenerOptions = { capture: false };
    const stopMutable = on(button, 'click', count, mutable);
    mutable.capture = true;

    // A getter that answers differently on a second read.
    let flips = 0;
    const stopFlipping = on(button, 'click', count, {
      get capture() {
        flips += 1;
        return flips === 1;
      },
    });

    // A getter that throws on a second read.
    let reads = 0;
    const stopThrowing = on(button, 'click', count, {
      get capture() {
        reads += 1;

        if (reads > 1) {
          throw new Error('capture was read twice');
        }

        return false;
      },
    });

    button.click();
    expect(clicks).toBe(3);

    stopMutable();
    stopFlipping();
    stopThrowing();
    button.click();

    expect(clicks).toBe(3);
  });

  test('the boolean capture shorthand registers a capture listener its cleanup removes', () => {
    const parent = document.createElement('div');
    const button = document.createElement('button');
    const phases: number[] = [];

    parent.append(button);

    const cleanup = on(
      parent,
      'click',
      (event) => {
        phases.push(event.eventPhase);
      },
      true,
    );

    button.click(); // a capture listener on the parent runs before the target
    expect(phases).toEqual([Event.CAPTURING_PHASE]);

    cleanup();
    button.click();

    expect(phases).toEqual([Event.CAPTURING_PHASE]);
  });

  test('an options object with capture registers a capture listener its cleanup removes', () => {
    const parent = document.createElement('div');
    const button = document.createElement('button');
    const phases: number[] = [];

    parent.append(button);

    const cleanup = on(
      parent,
      'click',
      (event) => {
        phases.push(event.eventPhase);
      },
      { capture: true },
    );

    button.click();
    expect(phases).toEqual([Event.CAPTURING_PHASE]);

    cleanup();
    button.click();

    expect(phases).toEqual([Event.CAPTURING_PHASE]);
  });

  test('scopes that share a handler keep separate listeners', () => {
    const first = document.createElement('section');
    const second = document.createElement('section');
    const button = document.createElement('button');
    let clicks = 0;
    // One function registered by two scopes: the shape two instances of an
    // island module produce with a module-level handler.
    const handler = (): void => {
      clicks += 1;
    };

    const disposeFirst = enhance(first, () => {
      on(button, 'click', handler);
    });
    const disposeSecond = enhance(second, () => {
      on(button, 'click', handler);
    });

    button.click();
    expect(clicks).toBe(2);

    // Disposing one scope must not take the other scope's listener with it.
    disposeFirst();
    button.click();
    expect(clicks).toBe(3);

    disposeSecond();
    button.click();
    expect(clicks).toBe(3);
  });

  test('function listeners are called with the current target as this', () => {
    const button = document.createElement('button');
    const received: unknown[] = [];

    const stops = [
      on(button, 'click', function () {
        received.push(this);
      }),
      on(window, 'online', function () {
        received.push(this);
      }),
      on(document, 'visibilitychange', function () {
        received.push(this);
      }),
    ];

    button.click();
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));

    for (const stop of stops) {
      stop();
    }

    expect(received).toHaveLength(3);
    expect(received[0]).toBe(button);
    expect(received[1]).toBe(window);
    expect(received[2]).toBe(document);
  });

  test('listener objects get handleEvent called on them, read at dispatch', () => {
    const button = document.createElement('button');
    const calls: string[] = [];
    const listener = {
      handleEvent(this: unknown, event: Event): void {
        calls.push(`first ${this === listener} ${event.type}`);
      },
    };

    const cleanup = on(button, 'click', listener);
    button.click();

    // The DOM looks handleEvent up when the event fires, so a replaced method
    // takes effect without registering the object again.
    listener.handleEvent = function (this: unknown): void {
      calls.push(`second ${this === listener}`);
    };
    button.click();

    cleanup();
    button.click();

    expect(calls).toEqual(['first true click', 'second true']);
  });

  test('once and signal options still apply to the registered listener', () => {
    const button = document.createElement('button');
    const controller = new AbortController();
    let onceClicks = 0;
    let signalClicks = 0;

    const stopOnce = on(
      button,
      'click',
      () => {
        onceClicks += 1;
      },
      { once: true },
    );
    const stopSignal = on(
      button,
      'click',
      () => {
        signalClicks += 1;
      },
      { signal: controller.signal },
    );

    button.click();
    controller.abort();
    button.click();

    expect(onceClicks).toBe(1);
    expect(signalClicks).toBe(1);

    // The platform has removed both already; their cleanups stay harmless.
    stopOnce();
    stopSignal();
    button.click();

    expect(onceClicks).toBe(1);
    expect(signalClicks).toBe(1);
  });

  test('synchronous DOM events dispatched inside an effect or memo do not leak tracking or ownership', () => {
    const input = document.createElement('input');
    document.body.append(input);

    const [trigger, setTrigger] = signal(0);
    const [fromFocus, setFromFocus] = signal(0);
    const [fromCustom, setFromCustom] = signal(0);
    const [fromMemoEvent, setFromMemoEvent] = signal(0);
    let effectRuns = 0;
    let memoRuns = 0;
    let leakedCleanups = 0;
    const listenerCalls = { focus: 0, memoPing: 0, ping: 0 };

    const stopFocus = on(input, 'focus', () => {
      listenerCalls.focus += 1;
      fromFocus();
      onCleanup(() => {
        leakedCleanups += 1;
      });
    });
    const stopCustom = on(input, 'ping', {
      handleEvent() {
        listenerCalls.ping += 1;
        fromCustom();
        onCleanup(() => {
          leakedCleanups += 1;
        });
      },
    });
    const stopMemoPing = on(input, 'memo-ping', () => {
      listenerCalls.memoPing += 1;
      fromMemoEvent();
      onCleanup(() => {
        leakedCleanups += 1;
      });
    });

    try {
      const stopEffect = effect(() => {
        trigger();
        effectRuns += 1;
        input.focus();
        input.dispatchEvent(new Event('ping'));
      });

      const derived = memo(() => {
        memoRuns += 1;
        input.dispatchEvent(new Event('memo-ping'));
        return trigger();
      });

      expect(derived()).toBe(0);
      expect(effectRuns).toBe(1);
      expect(memoRuns).toBe(1);
      // Every listener ran inside the effect or memo, so the checks below
      // test real reads and registrations, not missing ones.
      expect(listenerCalls).toEqual({ focus: 1, memoPing: 1, ping: 1 });

      // Signal reads inside synchronous listeners must not subscribe the
      // effect or memo that dispatched the event.
      setFromFocus(1);
      setFromCustom(1);
      setFromMemoEvent(1);
      expect(effectRuns).toBe(1);
      expect(derived()).toBe(0);
      expect(memoRuns).toBe(1);

      // Cleanups registered inside synchronous listeners must not attach to
      // the effect's owner.
      setTrigger(1);
      expect(effectRuns).toBe(2);
      expect(derived()).toBe(1);
      expect(memoRuns).toBe(2);
      expect(leakedCleanups).toBe(0);

      stopEffect();
      expect(leakedCleanups).toBe(0);
    } finally {
      stopFocus();
      stopCustom();
      stopMemoPing();
      input.remove();
    }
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

  test('a mount inside an effect is not rebuilt when a value read in setup changes', () => {
    const root = document.createElement('main');
    const [title, setTitle] = signal('first');
    let setups = 0;

    const stop = effect(() => {
      mount(root, () => {
        setups += 1;
        const heading = document.createElement('h1');
        heading.textContent = title(); // read once while building
        root.append(heading);
      });
    });

    const heading = root.firstChild;
    setTitle('second');

    expect(setups).toBe(1);
    expect(root.firstChild).toBe(heading);
    expect(root.textContent).toBe('first');

    stop();
  });

  test('a mount inside an effect clears its container outside that effect', () => {
    // Clearing runs a removed custom element's disconnectedCallback, whose
    // reads must not subscribe the effect that called mount().
    const root = document.createElement('main');
    const [flag, setFlag] = signal(0);
    let runs = 0;

    class ReadsOnRemove extends HTMLElement {
      disconnectedCallback(): void {
        flag();
      }
    }

    customElements.define('bindings-reads-on-remove', ReadsOnRemove);
    document.body.append(root);
    root.append(document.createElement('bindings-reads-on-remove'));

    try {
      const stop = effect(() => {
        runs += 1;
        mount(root, () => undefined);
      });

      setFlag(1);
      expect(runs).toBe(1);

      stop();
    } finally {
      root.remove();
    }
  });
});
