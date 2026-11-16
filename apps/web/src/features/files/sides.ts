import type { Side } from "@plugins/files/contract";
/** Why a side can't be shown as text, or "" when it can (or is missing). */
export function sideNote(side: Side): string {
  switch (side.kind) {
    case "text":
    case "missing":
      return "";
    case "binary":
      return `Binary file, ${(side.size / 1024).toFixed(1)} KB`;
    case "tooLarge":
      return `Too large to show (${(side.size / 1024 / 1024).toFixed(1)} MB)`;
  }
}
