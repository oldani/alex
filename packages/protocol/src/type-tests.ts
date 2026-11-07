/**
 * `true` when A and B are the same type. Apps check their runtime schemas against the wire types with
 * `true satisfies Equals<Static<typeof schema>, WireType>`, so a protocol change can't drift silently.
 */
export type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
