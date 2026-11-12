// Adapted from pi/apps/p2/src/runtime/durable.ts (MIT).
import type { RegistryValue } from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import {
  createRegistry,
  type Extension,
  type RegistryReader,
  type RegistrySnapshot,
} from "@earendil-works/pi-durable";
export function durableRegistry(
  extensions: RegistryValue<ReadonlyMap<string, Extension>>,
  context: Context,
): RegistryReader {
  const snapshots = new WeakMap<
    ReadonlyMap<string, Extension>,
    RegistrySnapshot
  >();
  return {
    snapshot() {
      const table = extensions.value;
      let snapshot = snapshots.get(table);
      if (!snapshot) {
        const registry = createRegistry();
        for (const extension of table.values()) registry.install(extension);
        snapshot = registry.snapshot();
        snapshots.set(table, snapshot);
      }
      return snapshot;
    },
    subscribe(listener) {
      const observation = extensions.observe(
        {
          advance: (call) => {
            if (call.kind === "value") listener();
          },
          end() {},
        },
        context,
      );
      return () => observation.detach();
    },
  };
}
