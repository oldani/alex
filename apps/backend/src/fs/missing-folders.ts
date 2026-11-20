import { stat } from "node:fs/promises";
import type { Watchable } from "@earendil-works/chord";
import type { Self } from "#src/app/v1/index.ts";

/** Whether `path` is an existing directory. */
export const isFolder = async (path: string) =>
  stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );

/**
 * Which of the `paths` of `source` are not folders, by path: polled at the given interval and read again when `source`
 * changes. Reads never overlap; a change during a read reads again once it ends. `source` is a query or another
 * source a follow can watch while it attaches (not a derive).
 */
export function followMissingFolders<T>(
  self: Pick<Self, "follow">,
  source: Watchable<T>,
  pollMs: () => number,
  paths: (value: T) => readonly string[],
): Watchable<Record<string, boolean>> {
  return self.follow(async (observer, ctx) => {
    const read = async () =>
      Object.fromEntries(
        await Promise.all(
          paths(source.value).map(async (path) => [
            path,
            !(await isFolder(path)),
          ]),
        ),
      ) as Record<string, boolean>;
    let stopped = false;
    let reading: Promise<void> | undefined;
    let again = false;
    const changed = () => {
      if (reading) {
        again = true;
        return;
      }
      reading = (async () => {
        do {
          again = false;
          const value = await read().catch(() => undefined);
          if (value && !stopped)
            observer.advance(
              { kind: "value", value, ops: [["r", value]], retired: false },
              ctx,
            );
        } while (again && !stopped);
        reading = undefined;
      })();
    };
    const watch = await source.watch(ctx);
    watch.start(async () => changed());
    const timer = setInterval(changed, pollMs());
    timer.unref();
    return {
      value: await read(),
      detach: async () => {
        stopped = true;
        clearInterval(timer);
        await watch.stop();
        await reading;
      },
    };
  });
}
