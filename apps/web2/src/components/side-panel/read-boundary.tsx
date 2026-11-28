import type { JSX } from "@solidjs/web";
import { Errored, Loading } from "solid-js";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/errors";

/**
 * A server read's content: a note while it loads, and the reason with Try again when it fails. It wraps only the
 * content, so Back and Close keep working.
 */
export function ReadBoundary(props: {
  loading?: string;
  children: JSX.Element;
}) {
  return (
    <Errored
      fallback={(error, retry) => (
        <div
          role="alert"
          class="flex flex-col items-center gap-2 px-3 py-6 text-center text-xs text-muted-foreground"
        >
          {errorText(error())}
          <Button size="xs" onClick={() => retry()}>
            Try again
          </Button>
        </div>
      )}
    >
      <Loading
        fallback={
          <p class="px-3 py-6 text-center text-xs text-muted-foreground">
            {props.loading ?? "Loading…"}
          </p>
        }
      >
        {props.children}
      </Loading>
    </Errored>
  );
}
