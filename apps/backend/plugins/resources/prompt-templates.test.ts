/**
 * Mirrors pi's packages/coding-agent/test/prompt-templates.test.ts (MIT License, Copyright (c) 2025 Mario Zechner).
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import {
  dedupeTemplates,
  expandPromptTemplate,
  loadTemplatesFromDir,
  parseCommandArgs,
  substituteArgs,
} from "./prompt-templates.js";

// substituteArgs
// ============================================================================

// substituteArgs
// ============================================================================

describe("substituteArgs", () => {
  test("should replace $ARGUMENTS with all args joined", () => {
    assert.equal(
      substituteArgs("Test: $ARGUMENTS", ["a", "b", "c"]),
      "Test: a b c",
    );
  });

  test("should replace $@ with all args joined", () => {
    assert.equal(substituteArgs("Test: $@", ["a", "b", "c"]), "Test: a b c");
  });

  test("should replace $@ and $ARGUMENTS identically", () => {
    const args = ["foo", "bar", "baz"];
    assert.equal(
      substituteArgs("Test: $@", args),
      substituteArgs("Test: $ARGUMENTS", args),
    );
  });

  // CRITICAL: argument values containing patterns should remain literal
  test("should NOT recursively substitute patterns in argument values", () => {
    assert.equal(
      substituteArgs("$ARGUMENTS", ["$1", "$ARGUMENTS"]),
      "$1 $ARGUMENTS",
    );
    assert.equal(substituteArgs("$@", ["$100", "$1"]), "$100 $1");
    assert.equal(substituteArgs("$ARGUMENTS", ["$100", "$1"]), "$100 $1");
  });

  test("should support mixed $1, $2, and $ARGUMENTS", () => {
    assert.equal(
      substituteArgs("$1: $ARGUMENTS", ["prefix", "a", "b"]),
      "prefix: prefix a b",
    );
  });

  test("should support mixed $1, $2, and $@", () => {
    assert.equal(
      substituteArgs("$1: $@", ["prefix", "a", "b"]),
      "prefix: prefix a b",
    );
  });

  test("should handle empty arguments array with $ARGUMENTS", () => {
    assert.equal(substituteArgs("Test: $ARGUMENTS", []), "Test: ");
  });

  test("should handle empty arguments array with $@", () => {
    assert.equal(substituteArgs("Test: $@", []), "Test: ");
  });

  test("should handle empty arguments array with $1", () => {
    assert.equal(substituteArgs("Test: $1", []), "Test: ");
  });

  test("should handle multiple occurrences of $ARGUMENTS", () => {
    assert.equal(
      substituteArgs("$ARGUMENTS and $ARGUMENTS", ["a", "b"]),
      "a b and a b",
    );
  });

  test("should handle multiple occurrences of $@", () => {
    assert.equal(substituteArgs("$@ and $@", ["a", "b"]), "a b and a b");
  });

  test("should handle mixed occurrences of $@ and $ARGUMENTS", () => {
    assert.equal(
      substituteArgs("$@ and $ARGUMENTS", ["a", "b"]),
      "a b and a b",
    );
  });

  test("should handle special characters in arguments", () => {
    // Note: $100 in argument doesn't get partially matched - full strings are substituted
    assert.equal(
      substituteArgs("$1 $2: $ARGUMENTS", ["arg100", "@user"]),
      "arg100 @user: arg100 @user",
    );
  });

  test("should handle out-of-range numbered placeholders", () => {
    // Note: Out-of-range placeholders become empty strings (preserving spaces from template)
    assert.equal(substituteArgs("$1 $2 $3 $4 $5", ["a", "b"]), "a b   ");
  });

  test("should handle unicode characters", () => {
    assert.equal(
      substituteArgs("$ARGUMENTS", ["日本語", "🎉", "café"]),
      "日本語 🎉 café",
    );
  });

  test("should preserve newlines and tabs in argument values", () => {
    assert.equal(
      substituteArgs("$1 $2", ["line1\nline2", "tab\tthere"]),
      "line1\nline2 tab\tthere",
    );
  });

  test("should handle consecutive dollar patterns", () => {
    assert.equal(substituteArgs("$1$2", ["a", "b"]), "ab");
  });

  test("should handle quoted arguments with spaces", () => {
    assert.equal(
      substituteArgs("$ARGUMENTS", ["first arg", "second arg"]),
      "first arg second arg",
    );
  });

  test("should handle single argument with $ARGUMENTS", () => {
    assert.equal(substituteArgs("Test: $ARGUMENTS", ["only"]), "Test: only");
  });

  test("should handle single argument with $@", () => {
    assert.equal(substituteArgs("Test: $@", ["only"]), "Test: only");
  });

  test("should handle $0 (zero index)", () => {
    assert.equal(substituteArgs("$0", ["a", "b"]), "");
  });

  test("should handle decimal number in pattern (only integer part matches)", () => {
    assert.equal(substituteArgs("$1.5", ["a"]), "a.5");
  });

  test("should handle $ARGUMENTS as part of word", () => {
    assert.equal(substituteArgs("pre$ARGUMENTS", ["a", "b"]), "prea b");
  });

  test("should handle $@ as part of word", () => {
    assert.equal(substituteArgs("pre$@", ["a", "b"]), "prea b");
  });

  test("should handle empty arguments in middle of list", () => {
    assert.equal(substituteArgs("$ARGUMENTS", ["a", "", "c"]), "a  c");
  });

  test("should handle trailing and leading spaces in arguments", () => {
    assert.equal(
      substituteArgs("$ARGUMENTS", ["  leading  ", "trailing  "]),
      "  leading   trailing  ",
    );
  });

  test("should handle argument containing pattern partially", () => {
    assert.equal(
      substituteArgs("Prefix $ARGUMENTS suffix", ["ARGUMENTS"]),
      "Prefix ARGUMENTS suffix",
    );
  });

  test("should handle non-matching patterns", () => {
    assert.equal(substituteArgs("$A $$ $ $ARGS", ["a"]), "$A $$ $ $ARGS");
  });

  test("should handle case variations (case-sensitive)", () => {
    assert.equal(
      substituteArgs("$arguments $Arguments $ARGUMENTS", ["a", "b"]),
      "$arguments $Arguments a b",
    );
  });

  test("should handle both syntaxes in same command with same result", () => {
    const args = ["x", "y", "z"];
    const result1 = substituteArgs("$@ and $ARGUMENTS", args);
    const result2 = substituteArgs("$ARGUMENTS and $@", args);
    assert.equal(result1, result2);
    assert.equal(result1, "x y z and x y z");
  });

  test("should handle very long argument lists", () => {
    const args = Array.from({ length: 100 }, (_, i) => `arg${i}`);
    const result = substituteArgs("$ARGUMENTS", args);
    assert.equal(result, args.join(" "));
  });

  test("should handle numbered placeholders with single digit", () => {
    assert.equal(substituteArgs("$1 $2 $3", ["a", "b", "c"]), "a b c");
  });

  test("should handle numbered placeholders with multiple digits", () => {
    const args = Array.from({ length: 15 }, (_, i) => `val${i}`);
    assert.equal(substituteArgs("$10 $12 $15", args), "val9 val11 val14");
  });

  test("should handle escaped dollar signs (literal backslash preserved)", () => {
    // Note: No escape mechanism exists - backslash is treated literally
    assert.equal(substituteArgs("Price: \\$100", []), "Price: \\");
  });

  test("should handle mixed numbered and wildcard placeholders", () => {
    assert.equal(
      substituteArgs("$1: $@ ($ARGUMENTS)", ["first", "second", "third"]),
      "first: first second third (first second third)",
    );
  });

  test("should handle command with no placeholders", () => {
    assert.equal(
      substituteArgs("Just plain text", ["a", "b"]),
      "Just plain text",
    );
  });

  test("should handle command with only placeholders", () => {
    assert.equal(substituteArgs("$1 $2 $@", ["a", "b", "c"]), "a b a b c");
  });
});

// ============================================================================
// substituteArgs - Positional Defaults
// ============================================================================

describe("substituteArgs - positional defaults", () => {
  test("should use default when positional arg is missing", () => {
    assert.equal(
      substituteArgs(`List exactly \${1:-7} next steps`, []),
      "List exactly 7 next steps",
    );
  });

  test("should support defaults for all arguments", () => {
    const template = `\${@:-default}\n\${ARGUMENTS:-default}`;

    assert.equal(substituteArgs(template, []), "default\ndefault");
    assert.equal(
      substituteArgs(template, ["This", "would", "be", "the", "arguments"]),
      "This would be the arguments\nThis would be the arguments",
    );
  });

  test("should use positional arg when present", () => {
    assert.equal(
      substituteArgs(`List exactly \${1:-7} next steps`, ["3"]),
      "List exactly 3 next steps",
    );
  });

  test("should use default when positional arg is empty", () => {
    assert.equal(substituteArgs(`Mode: \${1:-brief}`, [""]), "Mode: brief");
  });

  test("should support multiple positional defaults", () => {
    assert.equal(substituteArgs(`\${1:-7} \${2:-brief}`, []), "7 brief");
    assert.equal(substituteArgs(`\${1:-7} \${2:-brief}`, ["3"]), "3 brief");
    assert.equal(
      substituteArgs(`\${1:-7} \${2:-brief}`, ["3", "verbose"]),
      "3 verbose",
    );
  });

  test("should not recursively substitute patterns in arg values", () => {
    assert.equal(substituteArgs(`\${1:-7}`, ["$ARGUMENTS"]), "$ARGUMENTS");
    assert.equal(substituteArgs(`\${1:-7}`, ["$1"]), "$1");
  });

  test("should not recursively substitute patterns in default values", () => {
    assert.equal(substituteArgs(`\${1:-$ARGUMENTS}`, ["a", "b"]), "a");
    assert.equal(substituteArgs(`\${3:-$ARGUMENTS}`, ["a", "b"]), "$ARGUMENTS");
  });

  test("should support defaults with spaces", () => {
    assert.equal(substituteArgs(`\${1:-seven steps}`, []), "seven steps");
  });

  test("should support out-of-range positional defaults", () => {
    assert.equal(substituteArgs(`\${3:-fallback}`, ["a", "b"]), "fallback");
  });

  test("should mix positional defaults with existing placeholders", () => {
    assert.equal(substituteArgs(`$1 \${2:-x} $ARGUMENTS`, ["a"]), "a x a");
  });
});

// ============================================================================
// substituteArgs - Array Slicing (Bash-Style)
// ============================================================================

describe("substituteArgs - array slicing", () => {
  test(`should slice from index (\${@:N})`, () => {
    assert.equal(substituteArgs(`\${@:2}`, ["a", "b", "c", "d"]), "b c d");
    assert.equal(substituteArgs(`\${@:1}`, ["a", "b", "c"]), "a b c");
    assert.equal(substituteArgs(`\${@:3}`, ["a", "b", "c", "d"]), "c d");
  });

  test(`should slice with length (\${@:N:L})`, () => {
    assert.equal(substituteArgs(`\${@:2:2}`, ["a", "b", "c", "d"]), "b c");
    assert.equal(substituteArgs(`\${@:1:1}`, ["a", "b", "c"]), "a");
    assert.equal(substituteArgs(`\${@:3:1}`, ["a", "b", "c", "d"]), "c");
    assert.equal(
      substituteArgs(`\${@:2:3}`, ["a", "b", "c", "d", "e"]),
      "b c d",
    );
  });

  test("should handle out of range slices", () => {
    assert.equal(substituteArgs(`\${@:99}`, ["a", "b"]), "");
    assert.equal(substituteArgs(`\${@:5}`, ["a", "b"]), "");
    assert.equal(substituteArgs(`\${@:10:5}`, ["a", "b"]), "");
  });

  test("should handle zero-length slices", () => {
    assert.equal(substituteArgs(`\${@:2:0}`, ["a", "b", "c"]), "");
    assert.equal(substituteArgs(`\${@:1:0}`, ["a", "b"]), "");
  });

  test("should handle length exceeding array", () => {
    assert.equal(substituteArgs(`\${@:2:99}`, ["a", "b", "c"]), "b c");
    assert.equal(substituteArgs(`\${@:1:10}`, ["a", "b"]), "a b");
  });

  test("should process slice before simple $@", () => {
    assert.equal(
      substituteArgs(`\${@:2} vs $@`, ["a", "b", "c"]),
      "b c vs a b c",
    );
    assert.equal(
      substituteArgs(`First: \${@:1:1}, All: $@`, ["x", "y", "z"]),
      "First: x, All: x y z",
    );
  });

  test("should not recursively substitute slice patterns in args", () => {
    assert.equal(
      substituteArgs(`\${@:1}`, [`\${@:2}`, "test"]),
      `\${@:2} test`,
    );
    assert.equal(substituteArgs(`\${@:2}`, ["a", `\${@:3}`, "c"]), `\${@:3} c`);
  });

  test("should handle mixed usage with positional args", () => {
    assert.equal(
      substituteArgs(`$1: \${@:2}`, ["cmd", "arg1", "arg2"]),
      "cmd: arg1 arg2",
    );
    assert.equal(
      substituteArgs(`$1 $2 \${@:3}`, ["a", "b", "c", "d"]),
      "a b c d",
    );
  });

  test(`should treat \${@:0} as all args`, () => {
    assert.equal(substituteArgs(`\${@:0}`, ["a", "b", "c"]), "a b c");
  });

  test("should handle empty args array", () => {
    assert.equal(substituteArgs(`\${@:2}`, []), "");
    assert.equal(substituteArgs(`\${@:1}`, []), "");
  });

  test("should handle single arg array", () => {
    assert.equal(substituteArgs(`\${@:1}`, ["only"]), "only");
    assert.equal(substituteArgs(`\${@:2}`, ["only"]), "");
  });

  test("should handle slice in middle of text", () => {
    assert.equal(
      substituteArgs(`Process \${@:2} with $1`, ["tool", "file1", "file2"]),
      "Process file1 file2 with tool",
    );
  });

  test("should handle multiple slices in one template", () => {
    assert.equal(
      substituteArgs(`\${@:1:1} and \${@:2}`, ["a", "b", "c"]),
      "a and b c",
    );
    assert.equal(
      substituteArgs(`\${@:1:2} vs \${@:3:2}`, ["a", "b", "c", "d", "e"]),
      "a b vs c d",
    );
  });

  test("should handle quoted arguments in slices", () => {
    assert.equal(
      substituteArgs(`\${@:2}`, ["cmd", "first arg", "second arg"]),
      "first arg second arg",
    );
  });

  test("should handle special characters in sliced args", () => {
    assert.equal(
      substituteArgs(`\${@:2}`, ["cmd", "$100", "@user", "#tag"]),
      "$100 @user #tag",
    );
  });

  test("should handle unicode in sliced args", () => {
    assert.equal(
      substituteArgs(`\${@:1}`, ["日本語", "🎉", "café"]),
      "日本語 🎉 café",
    );
  });

  test("should combine positional, slice, and wildcard placeholders", () => {
    const template = `Run $1 on \${@:2:2}, then process $@`;
    const args = ["eslint", "file1.ts", "file2.ts", "file3.ts"];
    assert.equal(
      substituteArgs(template, args),
      "Run eslint on file1.ts file2.ts, then process eslint file1.ts file2.ts file3.ts",
    );
  });

  test("should handle slice with no spacing", () => {
    assert.equal(
      substituteArgs(`prefix\${@:2}suffix`, ["a", "b", "c"]),
      "prefixb csuffix",
    );
  });

  test("should handle large slice lengths gracefully", () => {
    const args = Array.from({ length: 10 }, (_, i) => `arg${i + 1}`);
    assert.equal(
      substituteArgs(`\${@:5:100}`, args),
      "arg5 arg6 arg7 arg8 arg9 arg10",
    );
  });
});

// ============================================================================
// parseCommandArgs
// ============================================================================

describe("parseCommandArgs", () => {
  test("should parse simple space-separated arguments", () => {
    assert.deepEqual(parseCommandArgs("a b c"), ["a", "b", "c"]);
  });

  test("should parse quoted arguments with spaces", () => {
    assert.deepEqual(parseCommandArgs('"first arg" second'), [
      "first arg",
      "second",
    ]);
  });

  test("should parse single-quoted arguments", () => {
    assert.deepEqual(parseCommandArgs("'first arg' second"), [
      "first arg",
      "second",
    ]);
  });

  test("should parse mixed quote styles", () => {
    assert.deepEqual(parseCommandArgs('"double" \'single\' "double again"'), [
      "double",
      "single",
      "double again",
    ]);
  });

  test("should handle empty string", () => {
    assert.deepEqual(parseCommandArgs(""), []);
  });

  test("should handle extra spaces", () => {
    assert.deepEqual(parseCommandArgs("a  b   c"), ["a", "b", "c"]);
  });

  test("should handle tabs as separators", () => {
    assert.deepEqual(parseCommandArgs("a\tb\tc"), ["a", "b", "c"]);
  });

  test("should handle quoted empty string", () => {
    // Empty quotes keep their position as an empty argument (#10867)
    assert.deepEqual(parseCommandArgs('"" " "'), ["", " "]);
    assert.deepEqual(parseCommandArgs("a '' c"), ["a", "", "c"]);
    assert.deepEqual(parseCommandArgs('a ""'), ["a", ""]);
  });

  test("should handle arguments with special characters", () => {
    assert.deepEqual(parseCommandArgs("$100 @user #tag"), [
      "$100",
      "@user",
      "#tag",
    ]);
  });

  test("should handle unicode characters", () => {
    assert.deepEqual(parseCommandArgs("日本語 🎉 café"), [
      "日本語",
      "🎉",
      "café",
    ]);
  });

  test("should handle newlines in quoted arguments", () => {
    assert.deepEqual(parseCommandArgs('"line1\nline2" second'), [
      "line1\nline2",
      "second",
    ]);
  });

  test("should treat unquoted newlines as separators", () => {
    assert.deepEqual(
      parseCommandArgs("label-2\n\nHere is some description #2."),
      ["label-2", "Here", "is", "some", "description", "#2."],
    );
  });

  test("should collapse mixed unquoted whitespace", () => {
    assert.deepEqual(parseCommandArgs("a\n\n\tb  c"), ["a", "b", "c"]);
  });

  test("should handle escaped quotes inside quoted strings", () => {
    // A backslash escapes the enclosing quote character inside a quoted argument (#11861)
    assert.deepEqual(parseCommandArgs('"quoted \\"text\\""'), [
      'quoted "text"',
    ]);
    assert.deepEqual(parseCommandArgs("'it\\'s here' next"), [
      "it's here",
      "next",
    ]);
    // Other backslashes stay literal, so paths keep them
    assert.deepEqual(
      parseCommandArgs("\"C:\\dir\\file\" '\\\\server\\share'"),
      ["C:\\dir\\file", "\\\\server\\share"],
    );
    assert.deepEqual(parseCommandArgs("\"it's\" 'a\\\"b'"), ["it's", 'a\\"b']);
    // Outside quotes a backslash is literal
    assert.deepEqual(parseCommandArgs('say \\"hi'), ["say", '\\"hi']);
  });

  test("should keep apostrophes inside words", () => {
    // Apostrophes in normal English must not open a quote (#11861)
    assert.deepEqual(parseCommandArgs("why doesn't the user's cache work"), [
      "why",
      "doesn't",
      "the",
      "user's",
      "cache",
      "work",
    ]);
    assert.deepEqual(parseCommandArgs("why doesn't this work"), [
      "why",
      "doesn't",
      "this",
      "work",
    ]);
  });

  test("should treat an unclosed quote as literal text", () => {
    // A quote without a closing match is kept as text (#11861)
    assert.deepEqual(parseCommandArgs("'tis the season"), [
      "'tis",
      "the",
      "season",
    ]);
    assert.deepEqual(parseCommandArgs('say "hello world'), [
      "say",
      '"hello',
      "world",
    ]);
    assert.deepEqual(parseCommandArgs("a '"), ["a", "'"]);
    assert.deepEqual(parseCommandArgs('"abc\\"'), ['"abc\\"']);
    assert.deepEqual(parseCommandArgs("\"it's\" 'x"), ["it's", "'x"]);
  });

  test("should handle trailing spaces", () => {
    assert.deepEqual(parseCommandArgs("a b c   "), ["a", "b", "c"]);
  });

  test("should handle leading spaces", () => {
    assert.deepEqual(parseCommandArgs("   a b c"), ["a", "b", "c"]);
  });
});

// ============================================================================
// Integration
// ============================================================================

describe("expandPromptTemplate", () => {
  // #10867
  test("should use positional default for empty quoted argument without shifting later args", () => {
    const template = {
      name: "review",
      description: "test",
      content: `Review $2. Focus: \${1:-correctness}.`,
      filePath: "/tmp/review.md",
      scope: "global" as const,
    };

    assert.equal(
      expandPromptTemplate('/review "" src/index.ts', [template]),
      "Review src/index.ts. Focus: correctness.",
    );
    assert.equal(
      expandPromptTemplate("/review '' src/index.ts", [template]),
      "Review src/index.ts. Focus: correctness.",
    );
  });

  test("should split template arguments on unquoted newlines", () => {
    const result = expandPromptTemplate(
      "/arg-test label-2\n\nHere is some description #2.",
      [
        {
          name: "arg-test",
          description: "test",
          content: `- arg1: $1\n- rest: \${@:2}`,
          filePath: "/tmp/arg-test.md",
          scope: "global" as const,
        },
      ],
    );

    assert.equal(
      result,
      "- arg1: label-2\n- rest: Here is some description #2.",
    );
  });

  test("should support template command separated from args by newline", () => {
    const result = expandPromptTemplate("/arg-test\nlabel-2", [
      {
        name: "arg-test",
        description: "test",
        content: "arg1: $1",
        filePath: "/tmp/arg-test.md",
        scope: "global" as const,
      },
    ]);

    assert.equal(result, "arg1: label-2");
  });
});

// ============================================================================
// Integration
// ============================================================================

describe("parseCommandArgs + substituteArgs integration", () => {
  test("should parse and substitute together correctly", () => {
    const input = 'Button "onClick handler" "disabled support"';
    const args = parseCommandArgs(input);
    const template = "Create component $1 with features: $ARGUMENTS";
    const result = substituteArgs(template, args);
    assert.equal(
      result,
      "Create component Button with features: Button onClick handler disabled support",
    );
  });

  test("should handle the example from README", () => {
    const input = 'Button "onClick handler" "disabled support"';
    const args = parseCommandArgs(input);
    const template =
      "Create a React component named $1 with features: $ARGUMENTS";
    const result = substituteArgs(template, args);
    assert.equal(
      result,
      "Create a React component named Button with features: Button onClick handler disabled support",
    );
  });

  test("should produce same result with $@ and $ARGUMENTS", () => {
    const args = parseCommandArgs("feature1 feature2 feature3");
    const template1 = "Implement: $@";
    const template2 = "Implement: $ARGUMENTS";
    assert.equal(
      substituteArgs(template1, args),
      substituteArgs(template2, args),
    );
  });
});

describe("loadTemplatesFromDir", () => {
  test("reads description, argument-hint, and falls back to the first line", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "alex-prompts-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(
      join(dir, "pr.md"),
      '---\ndescription: Review PRs\nargument-hint: "<PR-URL>"\n---\nReview: $@',
    );
    writeFileSync(
      join(dir, "empty-hint.md"),
      '---\nargument-hint: ""\n---\nDo something',
    );
    writeFileSync(join(dir, "notes.txt"), "not a template");
    const { templates, diagnostics } = loadTemplatesFromDir(dir, "project");
    assert.deepEqual(diagnostics, []);
    const byName = new Map(templates.map((tpl) => [tpl.name, tpl]));
    assert.deepEqual([...byName.keys()].sort(), ["empty-hint", "pr"]);
    assert.equal(byName.get("pr")?.argumentHint, "<PR-URL>");
    assert.equal(byName.get("pr")?.description, "Review PRs");
    assert.equal(byName.get("pr")?.content, "Review: $@");
    assert.equal(byName.get("empty-hint")?.argumentHint, undefined);
    assert.equal(byName.get("empty-hint")?.description, "Do something");
  });

  test("reports invalid YAML frontmatter and keeps valid siblings", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "alex-prompts-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const invalid = join(dir, "invalid.md");
    writeFileSync(
      invalid,
      "---\ndescription: Broken: unquoted colon\n---\nDo something.\n",
    );
    writeFileSync(join(dir, "valid.md"), "Valid prompt content.");
    const { templates, diagnostics } = loadTemplatesFromDir(dir, "global");
    assert.deepEqual(
      templates.map((tpl) => tpl.name),
      ["valid"],
    );
    assert.equal(diagnostics.length, 1);
    assert.equal(diagnostics[0]?.path, invalid);
    assert.match(diagnostics[0]?.message ?? "", /line 1, column 14/);
  });

  test("keeps the first template of a name and reports the rest", () => {
    const one = {
      name: "a",
      description: "",
      content: "1",
      filePath: "/p/a.md",
      scope: "project" as const,
    };
    const two = {
      ...one,
      content: "2",
      filePath: "/g/a.md",
      scope: "global" as const,
    };
    const { templates, diagnostics } = dedupeTemplates([one, two]);
    assert.deepEqual(templates, [one]);
    assert.equal(diagnostics[0]?.path, "/g/a.md");
  });

  test("leaves unknown commands alone", () => {
    assert.equal(expandPromptTemplate("/nope x", []), undefined);
    assert.equal(expandPromptTemplate("hello", []), undefined);
  });
});
