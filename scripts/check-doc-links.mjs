// Validates repository Markdown links and heading anchors: every relative link
// and every canonical GitHub blob/tree link back to this repository must resolve
// locally, and every Markdown fragment must match a heading anchor (GitHub slug
// rules). Inline links, angle-bracket destinations, reference definitions, and
// full or collapsed reference uses are all covered; unrelated external URLs are
// not fetched.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = resolve(fileURLToPath(import.meta.url), '..');
const rootDir = resolve(scriptDir, '..');

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.github']);
const REPOSITORY_ORIGIN = 'https://github.com';
const REPOSITORY_BLOB_PATH = /^\/domjuggler\/domjuggler\/blob\/main\/(.+)$/;
const REPOSITORY_TREE_PATH =
  /^\/domjuggler\/domjuggler\/tree\/main(?:\/(.*))?$/;

/** @param {string} dir @returns {string[]} */
function collectMarkdown(dir) {
  /** @type {string[]} */
  const files = [];

  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);

    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(entry) && !full.includes(`${sep}examples${sep}dist`)) {
        files.push(...collectMarkdown(full));
      }
    } else if (entry.endsWith('.md')) {
      files.push(full);
    }
  }

  return files;
}

// GitHub-style heading slug: lowercase, markdown formatting stripped,
// punctuation removed, spaces to dashes, duplicates suffixed with -1, -2, …
/** @param {string} markdown @returns {Set<string>} */
function headingAnchors(markdown) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  const anchors = new Set();
  let inFence = false;

  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }

    if (inFence) {
      continue;
    }

    const match = line.match(/^#{1,6}\s+(.*)$/);

    if (!match || match[1] === undefined) {
      continue;
    }

    const slugBase = match[1]
      .replace(/[*_`]/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N} _-]/gu, '')
      .replace(/ /g, '-');

    const count = seen.get(slugBase) ?? 0;
    seen.set(slugBase, count + 1);
    anchors.add(count === 0 ? slugBase : `${slugBase}-${count}`);
  }

  return anchors;
}

// Strips fenced code blocks and inline code spans so example links inside
// snippets are not validated.
/** @param {string} markdown @returns {string} */
function withoutCode(markdown) {
  const lines = [];
  let inFence = false;

  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      lines.push('');
      continue;
    }

    lines.push(inFence ? '' : line.replace(/`[^`]*`/g, ''));
  }

  return lines.join('\n');
}

const files = collectMarkdown(rootDir);
/** @type {string[]} */
const problems = [];
/** @type {Map<string, Set<string>>} */
const anchorCache = new Map();

/** @param {string} file @returns {Set<string>} */
function anchorsOf(file) {
  let anchors = anchorCache.get(file);

  if (!anchors) {
    anchors = headingAnchors(readFileSync(file, 'utf8'));
    anchorCache.set(file, anchors);
  }

  return anchors;
}

// Maps a canonical GitHub view of this repository back to its local target so
// links that work on npmjs.com are checked without network access.
/**
 * @param {string} target
 * @returns {{ fragment: string | undefined; pathPart: string } | null}
 */
function repositoryTarget(target) {
  if (!target.startsWith(REPOSITORY_ORIGIN)) {
    return null;
  }

  let url;

  try {
    url = new URL(target);
  } catch {
    return null;
  }

  if (url.origin !== REPOSITORY_ORIGIN) {
    return null;
  }

  const blobMatch = url.pathname.match(REPOSITORY_BLOB_PATH);
  const treeMatch = url.pathname.match(REPOSITORY_TREE_PATH);

  if (!blobMatch && !treeMatch) {
    return null;
  }

  return {
    fragment:
      url.hash === '' ? undefined : decodeURIComponent(url.hash.slice(1)),
    pathPart: decodeURIComponent(blobMatch?.[1] ?? treeMatch?.[1] ?? ''),
  };
}

// Validates one link destination (shared by inline links and reference
// definitions). Angle-bracket destinations are unwrapped, which is also the
// CommonMark form for paths containing spaces.
/** @param {string} file @param {string} rawTarget */
function checkTarget(file, rawTarget) {
  try {
    checkDecodedTarget(file, rawTarget);
  } catch (error) {
    if (error instanceof URIError) {
      problems.push(
        `${file}: malformed URI encoding in link target ${rawTarget}`,
      );
      return;
    }

    throw error;
  }
}

// Kept separate so every URI component decode is covered by one tidy,
// aggregating error boundary rather than terminating the checker early.
/** @param {string} file @param {string} rawTarget */
function checkDecodedTarget(file, rawTarget) {
  let target = rawTarget;

  if (target.startsWith('<') && target.endsWith('>')) {
    target = target.slice(1, -1);
  }

  const repositoryLink = repositoryTarget(target);

  if (
    target === '' ||
    (!repositoryLink && /^(https?:|mailto:|data:)/.test(target))
  ) {
    return;
  }

  const [relativePath = '', relativeFragment] = target.split('#');
  const pathPart = repositoryLink?.pathPart ?? relativePath;
  const fragment =
    repositoryLink?.fragment ??
    (relativeFragment === undefined
      ? undefined
      : decodeURIComponent(relativeFragment));
  const targetFile = repositoryLink
    ? resolve(rootDir, pathPart)
    : pathPart === ''
      ? file
      : resolve(dirname(file), decodeURIComponent(pathPart));

  if (
    repositoryLink &&
    targetFile !== rootDir &&
    !targetFile.startsWith(`${rootDir}${sep}`)
  ) {
    problems.push(`${file}: repository link escapes the project ${rawTarget}`);
    return;
  }

  if (!existsSync(targetFile)) {
    problems.push(`${file}: broken link target ${rawTarget}`);
    return;
  }

  if (fragment !== undefined && targetFile.endsWith('.md')) {
    if (!anchorsOf(targetFile).has(fragment.toLowerCase())) {
      problems.push(
        `${file}: missing anchor #${fragment} in ${pathPart || 'self'}`,
      );
    }
  }
}

for (const file of files) {
  const markdown = withoutCode(readFileSync(file, 'utf8'));

  // Inline links and images: [text](target), with optional <…> wrapping and
  // an optional "title".
  for (const match of markdown.matchAll(
    /!?\[[^\]]*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s[^)]*)?\s*\)/g,
  )) {
    if (match[1] !== undefined) {
      checkTarget(file, match[1]);
    }
  }

  // Reference definitions: [label]: target — validate every defined target
  // (labels are case-insensitive per CommonMark; angle-bracket destinations
  // may contain spaces).
  /** @type {Map<string, string>} */
  const definitions = new Map();

  for (const line of markdown.split('\n')) {
    const definition = line.match(/^\s*\[([^\]]+)\]:\s*(<[^>]*>|\S+)/);

    if (definition?.[1] !== undefined && definition[2] !== undefined) {
      definitions.set(definition[1].trim().toLowerCase(), definition[2]);
      checkTarget(file, definition[2]);
    }
  }

  // Reference uses: full [text][label] and collapsed [label][] forms must
  // point at a definition. (Shortcut [label] is skipped — indistinguishable
  // from prose brackets.)
  for (const use of markdown.matchAll(/\[([^\]]+)\]\[([^\]]*)\]/g)) {
    const label = (use[2] === '' ? use[1] : use[2])?.trim().toLowerCase();

    if (label !== undefined && !definitions.has(label)) {
      problems.push(`${file}: reference link [${label}] has no definition`);
    }
  }
}

console.log('\nmarkdown link check');

if (problems.length > 0) {
  for (const problem of problems) {
    console.error(`  ✗ ${problem}`);
  }

  process.exit(1);
}

console.log(
  `  ✓ all local and repository links and anchors resolve (${files.length} files)`,
);
