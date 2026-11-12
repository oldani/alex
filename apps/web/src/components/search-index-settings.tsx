import { useState } from "react";
import { useWatch } from "@earendil-works/chord/react";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { Search } from "@plugins/search/contract";
import { useContract } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import { Field, FieldLabel, FieldDescription } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

/** Settings → General: rebuild the message search index, with the job's progress. */
export function SearchIndexSettings() {
  const search = useContract(Search, {});
  const owner = search.ref?.variant === "owner" ? search.ref : undefined;
  const rebuilding = useWatch(owner?.rebuilding);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  async function rebuild() {
    if (!owner) return;
    setError("");
    setStarting(true);
    try {
      await owner.rebuild({}, BACKGROUND_CONTEXT);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setStarting(false);
    }
  }
  const running = !!rebuilding;
  return (
    <Field>
      <FieldLabel>Search index</FieldLabel>
      <Button
        variant="outline"
        className="self-start"
        disabled={!owner || running || starting}
        onClick={() => void rebuild()}
      >
        {running || starting ? "Rebuilding…" : "Rebuild search index"}
      </Button>
      {rebuilding && (
        <div role="status" className="flex flex-col gap-1">
          <Progress
            aria-label="Rebuild progress"
            value={
              rebuilding.total
                ? (rebuilding.done / rebuilding.total) * 100
                : null
            }
          />
          <span className="text-xs text-muted-foreground">
            {rebuilding.total
              ? `${rebuilding.done} of ${rebuilding.total} conversations`
              : "Starting…"}
          </span>
        </div>
      )}
      <FieldDescription>
        Re-reads every conversation, one at a time. Search keeps working
        meanwhile, with fewer results until it finishes.
      </FieldDescription>
      {(error || search.error) && (
        <p role="alert" className="text-sm text-destructive">
          {error || search.error}
        </p>
      )}
    </Field>
  );
}
