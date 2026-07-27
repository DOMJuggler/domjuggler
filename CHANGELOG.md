# Changelog

All notable changes to domjuggler are recorded here. This file follows the
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) structure and uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). It is maintained
manually: keep upcoming user-visible changes under `Unreleased`. When
publishing, move those entries into a dated version section and leave a fresh
`Unreleased` section above it.

## [Unreleased]

### Added

- Fine-grained reactive primitives: signals, memos, effects, batching, owner
  scopes, cleanup registration, and untracked reads.
- DOM-first enhancement, mounting, reactive bindings, anchored conditionals,
  and keyed lists.
- Host-agnostic island discovery and hydration with load, idle, visible, and
  media activation strategies.
- A self-contained standalone build for browsers that do not use a bundler.
- Runnable bundled and no-bundler examples, API guides, and release-readiness
  checks.
