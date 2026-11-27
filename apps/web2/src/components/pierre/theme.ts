import pierreDark from "@pierre/theme/pierre-dark";
import { themeToTreeStyles } from "@pierre/trees";

/**
 * Pierre's own theme for code; Reef only sets the surfaces Pierre exposes. Its worker resolves a light theme too, even
 * with `themeType: "dark"`, so both are named.
 */
export const codeTheme = {
  dark: "pierre-dark",
  light: "pierre-light",
} as const;
export const codeThemeType = "dark" as const;

/** The code surface, fonts and sizes inside Pierre's shadow roots. */
export const codeCSS = `
:host, pre, [data-code] {
  background-color: var(--color-code) !important;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  line-height: 1.25rem;
}
`;

/** Reef's surfaces on the tree host: the tree renders in a shadow root, so Tailwind can't reach it. */
const reefTreeOverrides: Record<string, string> = {
  "--trees-bg-override": "var(--color-sidebar)",
  "--trees-selected-bg-override": "var(--color-selection)",
  "--trees-focus-ring-color-override": "var(--color-ring)",
  "--trees-border-radius-override": "var(--radius-xl)",
  "--trees-font-family-override": "var(--font-sans)",
  "--trees-font-size-override": "var(--text-sm)",
  "--trees-search-bg-override": "var(--color-card)",
  "--trees-input-bg-override": "var(--color-card)",
  "--trees-git-modified-color-override": "var(--color-modified)",
  "--trees-status-modified-override": "var(--color-modified)",
  "--trees-git-added-color-override": "var(--color-added)",
  "--trees-status-added-override": "var(--color-added)",
  "--trees-git-deleted-color-override": "var(--color-removed)",
  "--trees-status-deleted-override": "var(--color-removed)",
};

export const treeStyles: Record<string, string> = {
  ...themeToTreeStyles(pierreDark),
  ...reefTreeOverrides,
};
