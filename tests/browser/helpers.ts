// Trusted, test-authored HTML fixtures. This file is the single allowlisted
// exception to the repo's no-HTML-sink rule (scripts/check-no-html-sinks.mjs):
// every browser-test fixture funnels through these wrappers, so the guard can
// scan tests/ while the raw assignments stay greppable in one place. Never
// pass anything but static, test-authored markup.

// Replaces document.body's content with a static fixture.
export function setBody(html: string): void {
  document.body.innerHTML = html;
}

// Replaces an element's content with a static fixture.
export function setHTML(element: Element, html: string): void {
  element.innerHTML = html;
}
