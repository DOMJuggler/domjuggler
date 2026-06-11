import { describe, expect, test } from 'vitest';
import { scanContent } from '../../scripts/check-no-html-sinks.mjs';

// Pattern fixtures for the HTML-sink source guard. This file deliberately
// quotes the banned forms, so it is denylisted in the guard itself — keep
// every fixture inside these arrays.

function hits(content: string): string[] {
  return scanContent('fixture.ts', content).map((violation) => violation.name);
}

const flagged: ReadonlyArray<[label: string, fixture: string]> = [
  ['dot assignment', "el.innerHTML = '<b>x</b>';"],
  ['assignment split across lines', 'el.innerHTML =\n  html;'],
  ['compound assignment', "el.outerHTML += '<i>y</i>';"],
  ['dot srcdoc assignment', 'frame.srcdoc = html;'],
  ['bracket-literal assignment', 'node["innerHTML"] = html;'],
  ['bracket-literal srcdoc assignment', "frame['srcdoc'] = html;"],
  ['insertAdjacentHTML call', "el.insertAdjacentHTML('beforeend', x);"],
  [
    'bracket-literal insertAdjacentHTML call',
    'el["insertAdjacentHTML"](where, x);',
  ],
  ['document.write call', "document.write('<p>');"],
  ['document.writeln call', "document.writeln('<p>');"],
  ['bracket-literal document.write call', 'document["write"]("<p>");'],
  ['bracket-literal document.writeln call', "document['writeln']('<p>');"],
  ['setHTMLUnsafe call', 'el.setHTMLUnsafe(x);'],
  ['parseHTMLUnsafe call', 'Document.parseHTMLUnsafe(x);'],
  ['bracket-literal parseHTMLUnsafe call', 'Document["parseHTMLUnsafe"](x);'],
  ['createContextualFragment call', 'range.createContextualFragment(x);'],
  ['eval call', "eval('1');"],
  ['bracket-literal eval call', 'window["eval"]("1");'],
  ['new Function', "const f = new Function('return 1');"],
  ['double-quoted javascript: URL', 'const u = "javascript:alert(1)";'],
  ['single-quoted javascript: URL', "const u = 'javascript:alert(1)';"],
  ['uppercase scheme (case-insensitive)', "const v = 'JavaScript:alert(1)';"],
  ['template-literal javascript: URL', 'const u = `javascript:alert(1)`;'],
  ['markdown javascript: link', '[click](javascript:alert(1))'],
  ['prop() with a sink property', "prop(el, 'innerHTML', x);"],
  ['prop() split across lines', "prop(\n  el,\n  'srcdoc',\n  x,\n);"],
  [
    'prop() with a call in the receiver',
    'prop(document.querySelector("iframe"), "srcdoc", html);',
  ],
  ['attr() with srcdoc', "attr(frame, 'srcdoc', html);"],
];

const clean: ReadonlyArray<[label: string, fixture: string]> = [
  ['prose naming a sink', 'Do not interpolate untrusted data into innerHTML.'],
  ['backtick scheme mention', 'Never use `javascript:` URLs in href values.'],
  ['naming eval without calling', 'Avoid eval and new Function entirely.'],
  [
    'identifiers containing eval',
    'const data = retrieval(query) ?? evaluate(x);',
  ],
  ['strict equality assertion', "expect(el.innerHTML === '<p>x</p>');"],
  ['loose comparison', 'if (node.innerHTML == cached) return;'],
  ['prop() with a safe property', "prop(input, 'value', draft);"],
  ['attr() with a safe attribute', "attr(link, 'href', url);"],
  [
    'prose naming attr()/prop() near a srcdoc mention',
    '### `attr()` and `prop()` are generic write bindings\n\nHTML-valued sinks — `innerHTML`, `outerHTML`, `srcdoc`.',
  ],
  [
    'writer APIs, not document.write',
    'stream.write(chunk); writer["write"](chunk);',
  ],
  ['quoted title, scheme-like prose', "read 'JavaScript: The Good Parts'"],
  ['plain markdown link', '[docs](./islands.md#treat-island-names)'],
];

describe('check-no-html-sinks guard patterns', () => {
  test('flags every banned usage form', () => {
    for (const [label, fixture] of flagged) {
      expect(hits(fixture), label).not.toHaveLength(0);
    }
  });

  test('stays silent on prose, assertions, and safe calls', () => {
    for (const [label, fixture] of clean) {
      expect(hits(fixture), label).toHaveLength(0);
    }
  });

  test('reports the line of the match, even when the assignment spans lines', () => {
    const violations = scanContent(
      'fixture.ts',
      'const a = 1;\nel.innerHTML =\n  html;\n',
    );

    expect(violations).toHaveLength(1);
    expect(violations[0]?.line).toBe(2);
    expect(violations[0]?.name).toBe('HTML-sink assignment');
  });
});
