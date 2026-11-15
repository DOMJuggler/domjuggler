import { memo, signal } from 'domjuggler/core';
import {
  attr,
  classList,
  enhance,
  on,
  prop,
  style,
  text,
} from 'domjuggler/dom';

const form = document.querySelector('#form');

if (form) {
  enhance(form, (root) => {
    const input = root.querySelector<HTMLInputElement>('#name');
    const bar = root.querySelector<HTMLElement>('#bar');
    const hint = root.querySelector('#hint');
    const submit = root.querySelector<HTMLButtonElement>('#submit');

    if (!input || !bar || !hint || !submit) {
      throw new Error('#form needs #name, #bar, #hint, and #submit inside it.');
    }

    // Seed from the DOM, not from ''. enhance() takes over markup the server
    // already rendered, and the user may have typed before this module loaded,
    // so the field's current value is the starting state. Seeding with ''
    // would show "Ada" in a field the hint calls empty.
    const [value, setValue] = signal(input.value);

    // memo(): derived, cached validity. Recomputes only when `value` changes.
    const valid = memo(() => value().trim().length >= 3);
    const touchedInvalid = () => value().length > 0 && !valid();

    on(input, 'input', () => setValue(input.value));

    // prop(): set the IDL boolean property, not an attribute.
    prop(submit, 'disabled', () => !valid());

    // classList(): toggle controlled classes; unrelated classes are preserved.
    classList(input, () => ({ valid: valid(), invalid: touchedInvalid() }));

    // attr(): reflect validity to assistive tech.
    attr(input, 'aria-invalid', () => (touchedInvalid() ? 'true' : 'false'));

    // text(): live hint message.
    text(hint, () =>
      valid()
        ? 'Looks good!'
        : `Enter at least 3 characters (${value().trim().length}/3).`,
    );

    // style(): patch controlled declarations; a strength bar that grows.
    style(bar, () => ({
      width: `${Math.min(value().trim().length, 10) * 10}%`,
      background: valid() ? 'seagreen' : 'crimson',
    }));

    on(form, 'submit', (event) => {
      event.preventDefault();
      if (valid()) {
        window.alert(`Account created for "${value().trim()}"`);
      }
    });
  });
}
