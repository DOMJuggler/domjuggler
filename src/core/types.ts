/** A teardown function that releases resources or undoes a side effect. */
export type Cleanup = () => void;

/** A zero-argument getter that returns the current value of a reactive signal. */
export type Accessor<T> = () => T;

// Internal, not re-exported. What the runtime's
// `typeof value === 'function'` checks match. The bare `Function` interface has
// no structural call signature, so it is listed explicitly; otherwise a broad
// `Function` value would pass as non-callable.
// biome-ignore lint/complexity/noBannedTypes: mirroring the runtime's typeof check requires matching the broad Function type too.
export type AnyCallable = ((...args: never[]) => unknown) | Function;

// Internal, not re-exported; shared with prop(). The members of T a setter
// accepts as a plain value: the runtime calls any function it is handed, so a
// function value has to arrive wrapped, `() => fn`. An object member with a
// required property is also marked as not a function: any function has a
// `name`, so it would otherwise pass as a `{ name: string }` value, and an
// updater returning the wrong type would compile. A member that `{}` already
// satisfies (`object`, `{}`, all-optional shapes) stays unmarked, since the
// marker would reject object literals there and the type admits a function
// anyway. A bare function that also fits the updater signature still
// type-checks; no type can tell that intent apart. The `0 extends 1 & T` arm
// keeps `any` permissive.
export type NonCallable<T> = 0 extends 1 & T
  ? T
  : T extends AnyCallable
    ? never
    : T extends object
      ? // biome-ignore lint/complexity/noBannedTypes: `{}` assignable to T is exactly the test for a type with no required property.
        {} extends T
        ? T
        : T & NotAFunction
      : T;

// Every function has `Symbol.hasInstance`, from `Function.prototype`, and
// plain data does not.
type NotAFunction = { readonly [Symbol.hasInstance]?: never };

/**
 * Writes a new value into a signal. Accepts either a raw value or an updater
 * function that receives the current value and returns the next one. A
 * directly passed function is always called as the updater, never stored; to
 * store a function value, return it from one: `setHandler(() => handler)`.
 */
export type Setter<T> = (value: NonCallable<T> | ((current: T) => T)) => T;

/**
 * A value that is either static or wrapped in an Accessor, allowing APIs to
 * accept both reactive and plain values uniformly. A function is always read
 * as the accessor, so a function-valued `T` is passed as `() => fn`.
 */
export type MaybeAccessor<T> = T | Accessor<T>;
