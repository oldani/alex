import solidV2 from "eslint-plugin-solid/configs/v2";
import { defineConfig } from "oxlint";

export default defineConfig({
  ignorePatterns: [
    "apps/web/file-routes.d.ts",
    "apps/web/**/*.gen.*",
    "docs/prototypes/**",
    "packages/app/v1/**",
  ],
  settings: solidV2.settings,
  options: { reportUnusedDisableDirectives: "error" },
  categories: { correctness: "error" },
  rules: {
    "no-unused-vars": [
      "error",
      { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
    ],
    // Keep the migration from introducing unrelated spread and alias rewrites.
    "unicorn/no-useless-spread": "off",
    "typescript/no-this-alias": "off",
    "typescript/no-explicit-any": "warn",
    "typescript/no-non-null-assertion": "warn",
  },
  overrides: [
    {
      files: ["apps/backend/plugins/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              {
                name: "@earendil-works/pi-durable",
                importNames: ["ROOT_CONVERSATION_ID"],
                message:
                  "Use currentConversation() for the branch that runs, or the conversation-wide helpers in @alex/app/v1/worker.",
              },
            ],
            patterns: [
              {
                group: [
                  "../*/*",
                  "!../*/contract.ts",
                  "../../*/*",
                  "!../../*/contract.ts",
                ],
                message:
                  "A plugin may import another plugin's contract.ts, nothing else of it.",
              },
              {
                regex: "^#",
                message:
                  "Plugins import only @alex/app/v1, their declared host packages, and their own files.",
              },
            ],
          },
        ],
      },
    },
    {
      files: ["apps/web/src/**"],
      jsPlugins: ["eslint-plugin-solid"],
      rules: solidV2.rules,
    },
  ],
});
