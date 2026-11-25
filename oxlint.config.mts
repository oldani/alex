import solidV2 from "eslint-plugin-solid/configs/v2";
import { defineConfig } from "oxlint";

export default defineConfig({
  ignorePatterns: [
    "apps/web/src/components/ui/**",
    "apps/web2/file-routes.d.ts",
    "apps/web2/**/*.gen.*",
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
      files: ["apps/web/**"],
      plugins: ["react", "jsx-a11y"],
      rules: {
        "react/exhaustive-deps": "error",
        "react/rules-of-hooks": "error",
        "react/no-array-index-key": "warn",
        // Hook correctness is enforced independently of React Compiler adoption.
        "react/globals": "off",
        "react/immutability": "off",
        "react/purity": "off",
        "react/refs": "off",
        "react/set-state-in-effect": "off",
        "jsx-a11y/prefer-tag-over-role": "off",
        "jsx-a11y/interactive-supports-focus": "error",
        "jsx-a11y/click-events-have-key-events": "error",
        "jsx-a11y/no-static-element-interactions": "error",
      },
    },
    {
      files: ["apps/web2/src/**"],
      jsPlugins: ["eslint-plugin-solid"],
      rules: solidV2.rules,
    },
  ],
});
