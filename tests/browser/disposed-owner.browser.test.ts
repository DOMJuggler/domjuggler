import { describe, expect, test, vi } from 'vitest';
import { root } from '../../src/core/index.js';
import { each, mount, on, when } from '../../src/dom/index.js';

const DISPOSED_OWNER_ERROR =
  'Cannot create or register owned work after its owner has been disposed.';

describe('DOM work under a disposed owner', () => {
  test('on() rejects before attaching a listener', () => {
    const button = document.createElement('button');
    // Attaching and then rolling back ends in the same state — the same error
    // and no live listener — so only the attach count shows the rejection
    // happened first.
    const attach = vi.spyOn(button, 'addEventListener');
    let calls = 0;

    expect(() => {
      root((dispose) => {
        dispose();
        on(button, 'click', () => {
          calls += 1;
        });
      });
    }).toThrow(DISPOSED_OWNER_ERROR);

    expect(attach).not.toHaveBeenCalled();

    button.click();
    expect(calls).toBe(0);
  });

  test('on() rolls back if the owner is disposed while attaching', () => {
    const target = new EventTarget();
    const addEventListener = target.addEventListener.bind(target);
    let calls = 0;
    let disposeOwner = (): void => {};

    target.addEventListener = (type, listener, options): void => {
      addEventListener(type, listener, options);
      disposeOwner();
    };

    expect(() => {
      root((dispose) => {
        disposeOwner = dispose;
        on(target, 'ping', () => {
          calls += 1;
        });
      });
    }).toThrow(DISPOSED_OWNER_ERROR);

    target.dispatchEvent(new Event('ping'));
    expect(calls).toBe(0);
  });

  test('mount() rejects before clearing existing children', () => {
    const host = document.createElement('main');
    const existing = document.createElement('p');
    let setupRuns = 0;

    host.append(existing);

    expect(() => {
      root((dispose) => {
        dispose();
        mount(host, () => {
          setupRuns += 1;
        });
      });
    }).toThrow(DISPOSED_OWNER_ERROR);

    expect([...host.childNodes]).toEqual([existing]);
    expect(setupRuns).toBe(0);
  });

  test('when() rejects before inserting region anchors', () => {
    const host = document.createElement('main');
    const existing = document.createElement('p');
    let renderRuns = 0;

    host.append(existing);

    expect(() => {
      root((dispose) => {
        dispose();
        when(host, true, () => {
          renderRuns += 1;
          return document.createElement('span');
        });
      });
    }).toThrow(DISPOSED_OWNER_ERROR);

    expect([...host.childNodes]).toEqual([existing]);
    expect(renderRuns).toBe(0);
  });

  test('each() rejects before inserting region anchors', () => {
    const host = document.createElement('main');
    const existing = document.createElement('p');
    let renderRuns = 0;

    host.append(existing);

    expect(() => {
      root((dispose) => {
        dispose();
        each(
          host,
          [1],
          (item) => item,
          () => {
            renderRuns += 1;
            return document.createElement('span');
          },
        );
      });
    }).toThrow(DISPOSED_OWNER_ERROR);

    expect([...host.childNodes]).toEqual([existing]);
    expect(renderRuns).toBe(0);
  });
});
