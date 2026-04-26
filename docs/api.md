# API Notes

This is still a snapshot of the current public surface, not a complete reference.

## `core`

Public primitives:

- `signal`
- `memo`
- `effect`
- `batch`
- `root`
- `onCleanup`
- `untrack`

Current status:

- the surface exists
- the real dependency graph now backs `signal`, `memo`, `effect`, `batch`, `root`, `onCleanup`, and `untrack`
- cleanup ownership through `root()` and `onCleanup()` is owner-linked
- `signal` tracks dependencies and uses `Object.is` equality
- `memo` is lazy and cached
- `effect` runs immediately and reruns when tracked sources change
- `effect` callbacks may return a cleanup function; `onCleanup()` remains the primary cleanup hook
- `batch` flushes queued effects when the outermost batch exits
- `untrack` suppresses dependency collection without changing owner context

Implemented behavior:

- `signal` uses `Object.is` equality
- `memo` is lazy and cached
- `batch` flushes synchronously when the outermost batch exits
- function-valued signals use `setValue(() => nextFn)`

Still intentionally small:

- custom equality options are not exposed in v1
- owner error boundaries are not part of v1

## `dom`

Public helpers:

- `enhance`
- `mount`
- `text`
- `attr`
- `prop`
- `classList`
- `style`
- `on`
- `when`
- `each`

Current status:

- `enhance` already creates a disposable cleanup scope
- `mount` currently shares that same early implementation
- `on()` already returns a cleanup function for event listeners
- the DOM write helpers are still one-shot rather than reactive bindings

Planned behavior:

- `enhance` preserves existing DOM
- `mount` owns a container root
- `when` and `each` will use anchored DOM updates

## `islands`

Public runtime surface:

- `createIslandRuntime`
- public islands types

Current status:

- internal helpers such as prop parsing and scheduling are no longer exported
- scheduled `load` hydration can now be canceled
- explicit disposal cleans up active islands
- failed hydration can be retried
- browser smoke tests cover load cancellation, active cleanup, and retry-after-failure

Still missing:

- a dedicated error-reporting policy for background hydration
- broader browser-driven tests for `visible` and `media` strategy behavior
