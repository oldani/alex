/** A resource file that was skipped or loaded with a problem. */
export type Diagnostic = { path: string; message: string };
/**
 * Records a path the result depends on (a file read, a directory listed, or a candidate that may not exist), so the
 * cache can tell when to load again.
 */
export type Track = (path: string) => void;
