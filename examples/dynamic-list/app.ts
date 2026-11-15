import { onCleanup, signal } from 'domjuggler/core';
import { classList, each, enhance, on, text, when } from 'domjuggler/dom';

interface Todo {
  id: number;
  label: string;
}

const [todos, setTodos] = signal<Todo[]>([
  { id: 1, label: 'Read the docs' },
  { id: 2, label: 'Try when() and each()' },
]);

let nextId = 3;

const app = document.querySelector('#app');

if (app) {
  enhance(app, (root) => {
    const form = root.querySelector('form');
    const input = root.querySelector<HTMLInputElement>('input');
    const reverse = root.querySelector('#reverse');
    const list = root.querySelector('#list');
    const status = root.querySelector('#status');

    if (!form || !input || !reverse || !list || !status) {
      throw new Error(
        '#app needs a form with an input, plus #reverse, #list, and #status.',
      );
    }

    on(form, 'submit', (event) => {
      event.preventDefault();
      const label = input.value.trim();
      if (!label) {
        return;
      }
      setTodos((current) => [...current, { id: nextId++, label }]);
      input.value = '';
    });

    // Reversing reuses rows by key, so each row's DOM (and checkbox state) is
    // moved, not rebuilt.
    on(reverse, 'click', () => setTodos((current) => [...current].reverse()));

    // when(): renders the empty-state only while the list is empty. It swaps
    // on the boolean flip, not on every list change.
    when(
      status,
      () => todos().length === 0,
      () => {
        const message = document.createElement('p');
        message.textContent = 'No todos yet — add one above.';
        return message;
      },
    );

    // each(): keyed by id. render runs once per key; its item accessor tracks
    // same-key replacements, while row-local state survives reorders.
    each(
      list,
      todos,
      (todo) => todo.id,
      (todo) => {
        const [done, setDone] = signal(false);

        const item = document.createElement('li');
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        const labelText = document.createElement('span');
        const remove = document.createElement('button');

        checkbox.type = 'checkbox';
        label.append(checkbox, ' ', labelText);
        remove.type = 'button';
        remove.setAttribute('aria-label', 'Remove');
        remove.textContent = '×';
        item.append(label, ' ', remove);

        text(labelText, () => todo().label);
        classList(item, () => ({ done: done() }));
        on(checkbox, 'change', () => setDone(checkbox.checked));
        on(remove, 'click', () =>
          setTodos((current) =>
            current.filter((entry) => entry.id !== todo().id),
          ),
        );

        // Runs when this row is removed (or the whole list disposes).
        onCleanup(() => {
          console.info(`[dynamic-list] disposed row ${todo().id}`);
        });

        return item;
      },
    );
  });
}
