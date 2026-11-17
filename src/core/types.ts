/** A teardown function that releases resources or undoes a side effect. */
export type Cleanup = () => void;

/** A zero-argument getter that returns the current value of a reactive signal. */
export type Accessor<T> = () => T;

// Internal, not re-exported; shared with prop(). What the runtime's
// `typeof value === 'function'` checks match. The bare `Function` interface has
// no structural call signature, so it is listed explicitly; otherwise a broad
// `Function` value would pass as non-callable.
// biome-ignore lint/complexity/noBannedTypes: mirroring the runtime's typeof check requires matching the broad Function type too.
export type AnyCallable = ((...args: never[]) => unknown) | Function;

// Internal, not re-exported. The members of T a setter accepts as a plain
// value: the runtime calls any function it is handed, so a function value has
// to arrive wrapped, `() => fn`. A bare function that also fits the updater
// signature still type-checks; no type can tell that intent apart. The
// `0 extends 1 & T` arm keeps `any` permissive.
export type NonCallable<T> = 0 extends 1 & T ? T : Exclude<T, AnyCallable>;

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
