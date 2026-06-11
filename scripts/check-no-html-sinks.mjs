// HTML-sink source guard — bans XSS-prone sink usage from the library source
// and from every surface a developer reads (README, docs, examples, JSDoc
// @example blocks).
//
// What it flags (usage forms only — prose that merely *names* a sink in a
// warning stays legal): innerHTML/outerHTML/srcdoc assignment (dot or
// bracket-literal access, including assignments split across lines),
// insertAdjacentHTML, document.write/writeln (dot or bracket-literal),
// setHTMLUnsafe, parseHTMLUnsafe, createContextualFragment, eval /
// new Function calls, javascript: URLs (case-insensitive) in a string,
// template-literal, attribute, or Markdown link position, and attr()/prop()
// with a literal HTML-sink name.
//
// Limits (deliberate): static text matching over whole-file content. Computed
// or aliased access — `el[name] = x`, a stored reference — slips through. This
// blocks regressions and stops teaching the footgun; it is not a security
// boundary. The pattern list is locked by fixtures in
// tests/unit/check-no-html-sinks.test.ts.
//
// Scope: every file `git ls-files --cached --others --exclude-standard`
// returns (tracked + untracked-but-not-gitignored, so new root docs are seen
// before they are committed), minus:
//   - STAGE_EXCEPTIONS — trees whose sink purge has not landed yet; shrink
//     this list as surfaces become clean, never grow it.
//   - DENYLIST — tracked files that legitimately show the banned forms.
//   - binary file extensions.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(scriptDir, '..');

// End state (stage 3): every enumerated file is scanned — no path carve-outs
// left, only the DENYLIST below. Test fixtures funnel through the allowlisted
// tests/browser/helpers.ts. If a new surface must be temporarily excluded,
// add its path prefix here and shrink the list again once it is clean.
const STAGE_EXCEPTIONS = [];

// Tracked files that deliberately show banned forms: the agent meta-doc,
// this script itself, the single allowlisted test-fixture helper (all
// browser-test fixtures funnel through it), and this guard's own pattern
// fixtures. Gitignored artifacts (dist/, examples/dist/, coverage/, the
// vendored standalone copy) are already excluded by `--exclude-standard`.
const DENYLIST = new Set([
  'AGENTS.md',
  'scripts/check-no-html-sinks.mjs',
  'tests/browser/helpers.ts',
  'tests/unit/check-no-html-sinks.test.ts',
]);

const BINARY_EXTENSIONS =
  /\.(?:png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|eot|zip|gz)$/i;

// Every regex is global (for matchAll over whole-file text) and written so
// `\s*` may span newlines — an assignment split across lines still matches.
/** @type {ReadonlyArray<{ name: string, regex: RegExp }>} */
export const PATTERNS = [
  {
    name: 'HTML-sink assignment',
    // Assignment forms only (`=`, `+=`) — `===`/`==` comparisons in
    // assertions are not flagged.
    regex: /\.\s*(?:innerHTML|outerHTML|srcdoc)\s*\+?=(?!=)/g,
  },
  {
    name: 'bracket-literal HTML-sink assignment',
    regex: /\[\s*["'`](?:innerHTML|outerHTML|srcdoc)["'`]\s*\]\s*\+?=(?!=)/g,
  },
  { name: 'insertAdjacentHTML()', regex: /\.\s*insertAdjacentHTML\s*\(/g },
  {
    name: 'bracket-literal sink call',
    regex:
      /\[\s*["'`](?:insertAdjacentHTML|setHTMLUnsafe|parseHTMLUnsafe|createContextualFragment|eval)["'`]\s*\]\s*\(/g,
  },
  {
    name: 'document.write()/writeln()',
    // Dot or bracket-literal access, bound to the `document` receiver so
    // unrelated writer APIs (`stream.write(chunk)`) stay legal.
    regex:
      /\bdocument\s*(?:\.\s*write(?:ln)?|\[\s*["'`]write(?:ln)?["'`]\s*\])\s*\(/g,
  },
  { name: 'setHTMLUnsafe()', regex: /\.\s*setHTMLUnsafe\s*\(/g },
  { name: 'parseHTMLUnsafe()', regex: /\bparseHTMLUnsafe\s*\(/g },
  {
    name: 'createContextualFragment()',
    regex: /\.\s*createContextualFragment\s*\(/g,
  },
  // Word-bounded call forms: `retrieval(` is not a hit, and naming `eval` or
  // `new Function` in prose (without a call) stays legal.
  { name: 'eval()', regex: /\beval\s*\(/g },
  { name: 'new Function()', regex: /\bnew\s+Function\s*\(/g },
  {
    // A quote, a template literal, or a Markdown link target right before
    // the scheme, matched case-insensitively (URL schemes are
    // case-insensitive). The `(?!\s)` keeps quoted prose like a book title
    // ("JavaScript: The Good Parts") legal; in the backtick form, `(?![\s`])`
    // keeps prose code-span mentions of the bare scheme legal while a
    // template-literal URL (content after the colon) is flagged.
    name: 'javascript: URL',
    regex:
      /["']javascript:(?!\s)|`javascript:(?![\s`])|\]\(javascript:(?!\s)/gi,
  },
  {
    // Best-effort: dynamic sink access routed through prop() with a literal
    // sink name. The receiver may contain calls and parens but neither `;`
    // nor a backtick, so the match can leap across neither statements in
    // code nor code-span mentions in Markdown prose. A computed property
    // name still slips through (see Limits).
    name: 'prop() targeting an HTML-sink property',
    regex: /\bprop\s*\(\s*[^;`]*?,\s*["'`](?:innerHTML|outerHTML|srcdoc)["'`]/g,
  },
  {
    // Same conduit as prop(): attr(el, "srcdoc", html) is
    // setAttribute("srcdoc", …), an HTML sink on iframes. innerHTML and
    // outerHTML are properties, not attributes, so srcdoc is the only
    // attribute-form sink.
    name: 'attr() targeting an HTML-sink attribute',
    regex: /\battr\s*\(\s*[^;`]*?,\s*["'`]srcdoc["'`]/g,
  },
];

/**
 * Scans one file's full text against the banned-pattern list.
 *
 * @param {string} path
 * @param {string} content
 * @returns {{ line: number, name: string, path: string, text: string }[]}
 */
export function scanContent(path, content) {
  /** @type {{ line: number, name: string, path: string, text: string }[]} */
  const violations = [];

  for (const pattern of PATTERNS) {
    for (const match of content.matchAll(pattern.regex)) {
      const index = match.index ?? 0;
      const lineStart = content.lastIndexOf('\n', index - 1) + 1;
      const lineEndRaw = content.indexOf('\n', index);
      const lineEnd = lineEndRaw === -1 ? content.length : lineEndRaw;

      violations.push({
        line: content.slice(0, index).split('\n').length,
        name: pattern.name,
        path,
        text: content.slice(lineStart, lineEnd).trim(),
      });
    }
  }

  return violations.sort((a, b) => a.line - b.line);
}

function listFiles() {
  const stdout = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: rootDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return stdout.split('\0').filter(Boolean);
}

/** @param {string} path */
function isScanned(path) {
  if (DENYLIST.has(path) || BINARY_EXTENSIONS.test(path)) {
    return false;
  }
  return !STAGE_EXCEPTIONS.some((prefix) => path.startsWith(prefix));
}

// --- Run (only when executed directly; tests import the helpers above) -----

const isMain =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  console.log('\nhtml-sink source guard');

  /** @type {{ path: string, line: number, name: string, text: string }[]} */
  const violations = [];
  let scanned = 0;

  for (const path of listFiles()) {
    if (!isScanned(path)) {
      continue;
    }

    let content;
    try {
      content = readFileSync(resolve(rootDir, path), 'utf8');
    } catch {
      // Deleted-but-still-listed worktree files are not a guard concern.
      continue;
    }

    scanned += 1;
    violations.push(...scanContent(path, content));
  }

  if (violations.length > 0) {
    console.error(`\n  ✗ ${violations.length} banned sink usage(s) found:\n`);

    for (const violation of violations) {
      console.error(
        `    ${violation.path}:${violation.line} — ${violation.name}\n      ${violation.text}`,
      );
    }

    console.error(
      '\n  Use enhance() over server-rendered HTML, clone a <template>, or build',
    );
    console.error(
      '  nodes with document.createElement; sanitize genuinely dynamic HTML',
    );
    console.error('  first (e.g. DOMPurify). See SECURITY.md.\n');
    process.exit(1);
  }

  const exceptionsNote =
    STAGE_EXCEPTIONS.length > 0
      ? `; not yet scanned: ${STAGE_EXCEPTIONS.join(' ')}`
      : '';

  console.log(
    `  ✓ no banned HTML/script sinks (${scanned} files scanned${exceptionsNote})\n`,
  );
}
