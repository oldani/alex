import { Title } from "@solidjs/meta";
import type { RouteDefinition } from "@solidjs/router";
import { httpStatus } from "@solidjs/web";

export const route = {
  preload: () => httpStatus(404),
} satisfies RouteDefinition;

export default function NotFound() {
  return (
    <main class="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-24 text-center">
      <Title>Not found · Alex</Title>
      <h1 class="text-3xl font-semibold tracking-tight md:text-4xl">
        Page not found
      </h1>
      <p class="text-sm text-muted-foreground">
        Nothing lives at this address.{" "}
        <a
          class="text-link underline decoration-ring/60 underline-offset-4 outline-none hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/30"
          href="/"
        >
          Start a new conversation
        </a>
      </p>
    </main>
  );
}
