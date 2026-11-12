import assert from "node:assert/strict";
import test from "node:test";
import { ftsQuery } from "./query.ts";

test("ftsQuery quotes every word, requires all, and prefixes the last", () => {
  assert.equal(ftsQuery("hello world"), '"hello" AND "world"*');
  assert.equal(ftsQuery("hel"), '"hel"*');
});

test("ftsQuery never passes FTS operators or quotes through", () => {
  assert.equal(ftsQuery("cats OR dogs"), '"cats" AND "OR" AND "dogs"*');
  assert.equal(ftsQuery("NEAR(a b)"), '"NEAR a" AND "b"*');
  assert.equal(ftsQuery('say "exact phrase"'), '"say" AND "exact phrase"');
  assert.equal(ftsQuery('a"b'), '"a b"*');
  assert.equal(ftsQuery("col:value -x ^y"), '"col value" AND "x" AND "y"*');
  assert.equal(ftsQuery("tx.draft"), '"tx draft"*');
});

test("ftsQuery answers nothing without a word", () => {
  assert.equal(ftsQuery(""), undefined);
  assert.equal(ftsQuery("   "), undefined);
  assert.equal(ftsQuery('"" * - ()'), undefined);
});
