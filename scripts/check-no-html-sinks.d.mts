// Hand-written declarations for the guard script so its unit test
// (tests/unit/check-no-html-sinks.test.ts) imports it with types; the main
// tsconfig does not enable allowJs.

export interface SinkViolation {
  line: number;
  name: string;
  path: string;
  text: string;
}

export declare const PATTERNS: ReadonlyArray<{
  name: string;
  regex: RegExp;
}>;

export declare function scanContent(
  path: string,
  content: string,
): SinkViolation[];
