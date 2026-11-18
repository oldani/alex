import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The repository root this server runs from. */
const CHECKOUT = fileURLToPath(new URL("../../../../", import.meta.url));

/** What `apps/web/build-record.ts` writes to `dist/.alex-build.json`; only the fields the server reads. */
type BuildRecord = { id: string; inputs: Record<string, string> };

/** The web build record in `webDist`, or `undefined` when there is none. */
export function readBuildRecord(webDist: string): BuildRecord | undefined {
  try {
    const value: unknown = JSON.parse(
      readFileSync(join(webDist, ".alex-build.json"), "utf8"),
    );
    if (!value || typeof value !== "object") return undefined;
    const { id, inputs } = value as Partial<BuildRecord>;
    return typeof id === "string" && inputs && typeof inputs === "object"
      ? { id, inputs }
      : undefined;
  } catch {
    return undefined;
  }
}

export type Updates = {
  /** The checkout this server runs from: the repository root. */
  readonly checkout: string;
  /** The web build pages should run, or `null` when none is built. */
  webBuild(): string | null;
  subscribe(listener: () => void): () => void;
};

export function createUpdates(options: { webDist: string }): Updates {
  const listeners = new Set<() => void>();
  const webBuild = readBuildRecord(options.webDist)?.id ?? null;
  return {
    checkout: CHECKOUT,
    webBuild: () => webBuild,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
