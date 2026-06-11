/** A teardown function that releases resources or undoes a side effect. */
export type Cleanup = () => void;

/**
 * A cleanup that may or may not exist (effect callbacks can optionally
 * return one).
 */
export type MaybeCleanup = Cleanup | undefined;

/** A zero-argument getter that returns the current value of a reactive signal. */
export type Accessor<T> = () => T;

/**
 * Writes a new value into a signal. Accepts either a raw value or an updater
 * function that receives the current value and returns the next one.
 */
export type Setter<T> = (value: T | ((current: T) => T)) => T;

/**
 * A value that is either static or wrapped in an Accessor, allowing APIs to
 * accept both reactive and plain values uniformly.
 */
export type MaybeAccessor<T> = T | Accessor<T>;
