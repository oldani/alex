/**
 * Reloads the page when the server serves another web build. A build is named by the entry script its `index.html`
 * loads, which carries the build's hash. The page reloads whatever it holds: runs live in the workers, and drafts on the
 * server.
 */
import { useEffect } from "react";
import { useWatch } from "@earendil-works/chord/react";
import { granted } from "@alex/app/v1";
import { Developer, DEVELOPER_OWNER } from "@plugins/developer/contract";
import { useContract } from "@/lib/chord";

const RELOADED = "alex-build-reload";

/** The entry script this page loaded, or `null` when it has none (tests). */
export function pageBuild(doc: Document = document): string | null {
  for (const script of doc.querySelectorAll<HTMLScriptElement>(
    'script[type="module"][src]',
  ))
    return script.getAttribute("src");
  return null;
}

/**
 * Whether to reload onto `served`: it names another build than the page's, and this tab hasn't reloaded for it yet.
 * The second check keeps a page that still loads the old build from reloading in a loop.
 */
export function shouldReload(
  page: string | null,
  served: string | null | undefined,
  reloadedFor: string | null,
): served is string {
  return (
    page !== null &&
    typeof served === "string" &&
    served !== page &&
    served !== reloadedFor
  );
}

/** Keeps this page on the server's web build. */
export function usePageUpdate() {
  const { ref } = useContract(Developer, {});
  const served = useWatch(granted(ref, ...DEVELOPER_OWNER)?.webBuild);
  useEffect(() => {
    if (!shouldReload(pageBuild(), served, sessionStorage.getItem(RELOADED)))
      return;
    sessionStorage.setItem(RELOADED, served);
    location.reload();
  }, [served]);
}
