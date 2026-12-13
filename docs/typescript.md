# TypeScript

The examples across these docs are written in plain JavaScript, because
domjuggler's main path is a static page with no build step. But the library is
written in TypeScript and ships its own declarations, so a typed project gets
full inference and checking with nothing extra to install. This page covers what
is inferred for you, the few places you need to help the compiler, and how to
type islands safely.

## Types Ship With The Package

There is no `@types/domjuggler` — the types come from the package itself. Every
entry point (`domjuggler`, `domjuggler/core`, `domjuggler/dom`,
`domjuggler/islands`, and `domjuggler/standalone`, which shares the root
entry's declarations) has a matching `.d.ts` wired through the package's
`exports` map, so imports resolve their types automatically:

```ts verify
import { signal, enhance, on, text } from "domjuggler";
import type { Accessor, Setter, IslandInit } from "domjuggler";
```

Values and types can both come from the root entry (it re-exports everything) or
from the layer entries. Use `import type` for the type-only imports so they are
erased from the output.

Any reasonably modern `tsconfig.json` works. The hard requirements are the DOM
lib — domjuggler is a browser runtime — and the ES2015 or later standard
library, which a `target` or `lib` of ES2015 or later provides. TypeScript 5
defaults to ES5, so set one of them:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "verbatimModuleSyntax": true
  }
}
```

Use `"module": "NodeNext"` with `"moduleResolution": "nodenext"` if that matches
your project instead — the package's `exports` map is understood by both. You do
not need `paths` or `typeRoots` entries.

## Signals Are Generic

`signal<T>(initial)` infers `T` from the initial value and returns a typed
`[Accessor<T>, Setter<T>]` pair. Most of the time you write nothing:

```ts
const [count, setCount] = signal(0);      // Accessor<number>, Setter<number>
const [label, setLabel] = signal("idle"); // string
```

Annotate explicitly when the values you will store are wider than the initial
value — the classic cases are a nullable value or an empty collection:

```ts
interface User { id: number; name: string; }

const [user, setUser] = signal<User | null>(null);
const [ids, setIds] = signal<number[]>([]);
```

The setter accepts either a new value or an updater that receives the current
one, and both are type-checked:

```ts
setCount((n) => n + 1);          // ok — number -> number
setUser({ id: 1, name: "Ada" }); // ok
// setCount("2");                // ✗ string is not number
```

A function handed to the setter is always treated as an updater: the setter
calls it with the current value and stores what it returns. It cannot tell a
function you want to store from an updater, so a signal that holds a function
needs the function returned from an updater:

```ts verify
import { signal } from "domjuggler/core";

// The action an "Are you sure?" dialog runs when the user clicks OK.
const deleteItem = (): void => {
  console.log("item deleted");
};

// Holds that action, or null while there is nothing to confirm.
const [onConfirm, setOnConfirm] = signal<(() => void) | null>(null);

// Wrong: the setter would call deleteItem right now, as an updater, deleting
// the item before anyone confirms, and then store what it returns: undefined.
// TypeScript rejects this call, since deleteItem returns no action.
// @ts-expect-error deleteItem is not an updater.
setOnConfirm(deleteItem);

// Right: this updater returns deleteItem, so deleteItem is stored, not run.
setOnConfirm(() => deleteItem);

// Later, when the user clicks OK:
onConfirm()?.(); // logs "item deleted"
```

TypeScript does not catch every case. A function that also fits the updater's
shape compiles and still runs at once — for example `() => undefined` handed
to a signal of `(() => void) | undefined` — so always wrap. `prop()` follows
the same rule; see
[Function-valued properties](./dom.md#function-valued-properties).

### Passing A Signal Around

domjuggler intentionally exports no `Signal<T>` tuple type — a signal is just
the `[Accessor<T>, Setter<T>]` pair `signal()` returns. When a function needs to
accept a whole signal, compose the type from the two exported building blocks:

```ts
import type { Accessor, Setter } from "domjuggler";

type Signal<T> = readonly [Accessor<T>, Setter<T>];

function wireToggle([open, setOpen]: Signal<boolean>, button: HTMLElement) {
  text(button, () => (open() ? "Close" : "Open"));
  on(button, "click", () => setOpen((v) => !v));
}
```

More often you only need to pass the reader, which is exactly `Accessor<T>`, or
accept "a value or a reactive value", which is `MaybeAccessor<T>` — the same type
the DOM bindings take, which always treat a function as the accessor.

## Memos And Effects

`memo<T>(fn)` returns an `Accessor<T>` inferred from the function's return type.
`effect()` returns a `Cleanup`, and an effect callback may itself return a
`Cleanup` that runs before each re-run and on disposal:

```ts
const total = memo(() => items().reduce((sum, i) => sum + i.price, 0)); // Accessor<number>

effect(() => {
  const id = setInterval(tick, 1000);
  return () => clearInterval(id); // typed as Cleanup, runs on cleanup/re-run
});
```

Ownership callbacks are synchronous. Direct async callbacks passed to
`effect()`, `root()`, `enhance()`, or `mount()` are type errors:

```ts
// Error: an effect cannot track reads or own cleanup after await.
effect(async () => {
  await loadData();
});
```

The compiler reports this rejection as a generic assignability error rather
than a custom message. If you see the following diagnostic on one of these
four calls, the cause is an async (or otherwise Promise-returning) callback:

```text
error TS2345: Argument of type '() => Promise<void>' is not assignable to
parameter of type 'never'.
```

TypeScript intentionally allows an async function to be assigned to a
`() => void` variable. That indirection can hide the promise from static
checking, so the runtime also rejects PromiseLike results and disposes work
created synchronously before the callback returned.

### Generic Wrappers

A helper that forwards its callback to one of these four calls meets the same
check from the other side. While the callback's return type is still a type
parameter, TypeScript cannot resolve the check, so a wrapper typed with a plain
generic callback is rejected even if every caller is synchronous, and even with
a bound such as `T extends string`:

```text
error TS2345: Argument of type '(dispose: Cleanup) => T' is not assignable to
parameter of type 'SynchronousRoot<T>'.
```

Type the wrapper's parameter with the call's own parameter type instead. The
check then travels into the wrapper, so its callers keep both inference and the
async rejection:

```ts verify
import { root } from "domjuggler/core";

function withRoot<T>(fn: Parameters<typeof root<T>>[0]): T {
  return root<T>(fn);
}

const answer: number = withRoot(() => 42);

// @ts-expect-error async callbacks are still rejected.
withRoot(async () => 42);
```

The same shape covers the others: `Parameters<typeof effect<R>>[0]` for
`effect()`, and `Parameters<typeof enhance<E, R>>[1]` or
`Parameters<typeof mount<E, R>>[1]` for a setup callback. Casting the callback
instead (`fn as …`) also compiles, but it switches the async check off for every
caller of the wrapper.

Setters meet the same deferred check. In generic code, `set(value)` with
`value: T` is rejected even under a bound such as `T extends number`, because
the check against function values cannot be resolved while `T` is a type
parameter. Return the value from an updater instead, which stores it whatever
`T` turns out to be:

```ts verify
import { signal } from "domjuggler/core";

function resettable<T>(initial: T) {
  const [value, setValue] = signal(initial);
  return [value, () => setValue(() => initial)] as const;
}

const [count, reset] = resettable(0);
reset();
console.log(count());
```

## DOM Bindings

The bindings split into two groups by how strict their value type is.

`text()` and `attr()` accept `MaybeAccessor<unknown>` — they stringify whatever
you give them, so they are deliberately permissive:

```ts
text(node, count); // any value; coerced to a string
attr(node, "aria-expanded", () => String(open())); // any value; coerced
```

That permissiveness is why the compiler cannot help you here. `attr()` removes
an attribute for `null`, `undefined`, and `false`, so passing the boolean
directly would *delete* `aria-expanded` when closed instead of writing
`"false"` — a type-correct call with the wrong ARIA semantics. Wrap the boolean
in `String()`, as the [DOM guide](dom.md#attrnode-name-value) does.

`prop()` is the type-safe one. It is generic over the element and the property
name, so the key is checked against the element and the value must match that
property's type:

```ts
const input = document.querySelector<HTMLInputElement>("#email")!;

prop(input, "disabled", saving);      // value must be MaybeAccessor<boolean>
prop(input, "value", email);          // value must resolve to a string
// prop(input, "disabled", () => "x"); // ✗ string is not assignable to boolean
// prop(input, "nope", true);          // ✗ "nope" is not a property of HTMLInputElement
```

The value is checked against that property's type when the key is a literal
and the element type is not a union. A union, of keys such as
`"value" | "disabled"` or of element types, accepts a value that fits any of
its members, so narrow it before the call. And `keyof` proves only that the
property exists, not that it can be assigned:
`prop(input, "offsetWidth", 123)` compiles, then throws.

`classList()` takes a `ClassListValue` (a class string, a `readonly string[]`,
or a `Record<string, boolean | null | undefined>` map) and `style()` takes a
`StyleValue` (`Record<string, string | number | null | undefined>`):

```ts
classList(panel, () => ({ "is-open": open(), "is-busy": saving() }));
style(panel, () => ({ opacity: open() ? 1 : 0, "--gap": "8px" }));
```

`style()` accepts any element with inline styles — an `HTMLElement`, an
`SVGElement`, a `MathMLElement` — but not a bare `Element`, which is what
`querySelector()` returns without a type argument. Narrow it first, with
`instanceof` or `querySelector<SVGRectElement>(…)`.

## Events Infer Native Event Types

`on(target, type, handler)` maps native event names through the target's DOM
event map. A button `click` receives `MouseEvent` (recent TypeScript DOM libs
type it as `PointerEvent`, a subtype of `MouseEvent`), an input `keydown`
receives `KeyboardEvent`, and `window` / `document` use their own maps.
Function listeners also infer `this` as the target:

```ts verify
import { on } from "domjuggler/dom";

const button = document.createElement("button");
const input = document.createElement("input");

on(button, "click", function (event) {
  const mouse: MouseEvent = event;
  const target: HTMLButtonElement = this;
  console.log(mouse.type, target.disabled);
});

on(input, "keydown", (event) => {
  const keyboard: KeyboardEvent = event;
  console.log(keyboard.key);
});
```

Arbitrary event names, targets known only as `EventTarget`, and bare `Element`
references (what `querySelector()` returns without a type argument, matching
`lib.dom`) intentionally fall back to the base `Event`. Narrow with `instanceof`
or `querySelector<HTMLElement>(…)` when you want the HTML event map. As with the
platform API, `event.target` and `event.currentTarget` retain their standard
broad DOM types, so reading the already-typed element in scope is often
simplest:

```ts verify
import { on } from "domjuggler/dom";

const field = document.createElement("input");
on(field, "input", () => {
  console.log(field.value);
});
```

A custom event gets the base `Event` too, so cast it to read its payload.
TypeScript rejects a handler whose parameter is typed `CustomEvent`, as it does
with `addEventListener()`:

```ts verify
import { on } from "domjuggler/dom";

const panel = document.createElement("section");
on(panel, "panel:open", (event) => {
  const { detail } = event as CustomEvent<{ id: number }>;
  console.log(detail.id);
});
```

To type a custom event once for every listener, declare it in the target's
event map, such as `HTMLElementEventMap`; `on()` then infers it like a native
event.

## Typed Regions: when() And each()

`each<Item, Key>()` infers `Item` from the list and `Key` from the key function,
so the `render` callback is fully typed. The render function must return
`DomContent` — a `Node`, a `DocumentFragment`, an array of nodes, or
`null`/`undefined`:

```ts
interface Todo { id: number; label: string; done: boolean; }

const [todos, setTodos] = signal<Todo[]>([]);

each(
  list,
  todos,               // readonly Todo[]
  (todo) => todo.id,   // Key inferred as number
  (todo, index) => {   // todo: Accessor<Todo>; index: Accessor<number>
    const li = document.createElement("li");
    text(li, () => `${index() + 1}. ${todo().label}`);
    return li;         // Node satisfies DomContent
  },
);
```

`when(parent, condition, render, fallback?)` takes a `MaybeAccessor<unknown>`
condition (any truthy/falsy value) and `render`/`fallback` functions that also
return `DomContent`.

A builder may also simply not return, which is how you render nothing:

```ts
function renderNothing() {}   // inferred return type: void

when(panel, open, renderNothing);
```

`DomContent` alone would reject that, because a declared function with no
`return` infers `void` rather than `undefined`. Both operators therefore accept
`DomContentResult` — `DomContent | void` — in every builder position. Use
`DomContent` to annotate the content a builder *produces*, and
`DomContentResult` only when you annotate the builder itself:

```ts
const empty: DomContent = undefined;
const build: () => DomContentResult = renderNothing;
```

Widening applies to the return position only — region rendering stays
synchronous. A builder whose type says it returns a Promise is rejected at
compile time. One hidden behind a `() => void` annotation cannot be, because
an `async` function is assignable to that type, so the runtime rejects it
instead — with a `TypeError` naming the cause, and its rejection observed so it
does not also escape as an unhandled one:

```ts
const builder: () => void = async () => { /* ... */ };

when(panel, open, builder);   // compiles, then throws at render time
```

## Typing Islands

Islands are where types earn their keep, because the props come from a
`data-props` attribute as JSON. The runtime types them as `unknown` on purpose —
you should **validate** that untrusted input, not cast it.

`IslandInit<Props>` is the signature an island module's synchronous `init` must
satisfy. It may return a cleanup function, `null`, or `undefined`. Start async
work inside `init()` and cancel it from that cleanup. Leaving `Props` as its
default means `props` is `unknown`:

```ts verify
import { enhance, signal, text, on } from "domjuggler";
import type { IslandInit } from "domjuggler";

interface CounterProps { start: number; }

// Parse + validate, don't cast: data-props is markup input.
function toCounterProps(raw: unknown): CounterProps {
  const start =
    typeof raw === "object" && raw !== null && "start" in raw
      ? Number((raw as Record<string, unknown>).start)
      : 0;
  return { start: Number.isFinite(start) ? start : 0 };
}

export const init: IslandInit = (element, props) => {
  const { start } = toCounterProps(props);

  return enhance(element, () => {
    const [count, setCount] = signal(start);
    const output = element.querySelector("[data-count]");
    const inc = element.querySelector("[data-inc]");

    if (!output || !inc) {
      throw new Error("The counter island needs [data-count] and [data-inc].");
    }

    text(output, () => String(count()));
    on(inc, "click", () => setCount((n) => n + 1));
  });
};
```

On the host side, `createIslandRuntime` is generic over `Props`, and the module
each island resolves to is an `IslandModuleLike<Props>`. The default is
`unknown`. If you choose a concrete `Props`, `getProps` becomes required so the
type cannot promise validation that the runtime never performed. TypeScript can
infer `Props` from `getProps`, but that can depend on whether `getProps` comes
before `resolve`, and a bare `JSON.parse()` result makes it `any`. Pass the type
argument, as shown below, so `init()` is always typed; validating in `getProps`
is still what checks the data. You can name `IslandModuleLike` directly to type
an allowlist map:

```ts verify
import { createIslandRuntime } from "domjuggler/islands";

interface CounterProps { start: number; }

function validateCounterProps(value: unknown): CounterProps {
  if (
    typeof value !== "object" ||
    value === null ||
    !("start" in value) ||
    typeof value.start !== "number"
  ) {
    throw new TypeError("Counter props require a numeric start value.");
  }

  return { start: value.start };
}

const typedRuntime = createIslandRuntime<CounterProps>({
  getProps: (element) => {
    const source = element.getAttribute("data-props");
    return validateCounterProps(JSON.parse(source ?? "{}"));
  },
  resolve: async () => ({
    init(_element, props) {
      console.log(props.start); // CounterProps, after validation
    },
  }),
});

typedRuntime.scan();
```

For a heterogeneous island registry, keep the runtime at its default `unknown`
and validate inside each module. The allowlist then has one honest shared type:

```ts
import { createIslandRuntime } from "domjuggler";
import type { IslandModuleLike } from "domjuggler";

const ISLANDS = new Map<string, () => Promise<IslandModuleLike>>([
  ["counter", () => import("./islands/counter.js")],
  ["todo-list", () => import("./islands/todo-list.js")],
]);

const runtime = createIslandRuntime({
  resolve: (name) => {
    // name comes from data-island — look it up, never build an import from it.
    const load = ISLANDS.get(name);
    if (!load) throw new Error(`Unknown island: ${name}`);
    return load();
  },
});

const cleanup = runtime.scan(document);
```

`IslandModuleLike` covers the shapes a module can take — a named `init` export
or a default export that is the init function — so either resolves without a
cast. See [Islands](./islands.md#treat-island-names-and-props-as-untrusted) for
the full untrusted-input rationale.

## Exported Types

Every public type, by entry point:

- **`domjuggler/core`** — `Accessor<T>`, `Setter<T>`, `Cleanup`,
  `MaybeAccessor<T>`
- **`domjuggler/dom`** — `ClassListValue`, `StyleValue`, `DomContent`,
  `DomContentResult`, `RegionOptions`, `DomSetup<T>`
- **`domjuggler/islands`** — `IslandActivationStrategy`, `IslandInit<Props>`,
  `IslandModule<Props>`, `IslandModuleLike<Props>`, `IslandRuntime`,
  `IslandRuntimeOptions<Props>`

The root `domjuggler` entry re-exports all of them alongside the runtime
functions, and `domjuggler/standalone` ships the same surface — its
declarations are the root entry's.

Read next:

- [API Reference](./api.md)
- [Islands](./islands.md)
