import {
  Connection,
  LocalExecutionEnv,
  localDaemon,
} from "@earendil-works/pi-env";
import {
  NodeExecutionEnv,
  FileError,
  type ExecutionEnv,
} from "../agent/execution-env.js";

/** One lazy daemon connection per backend. Constructors do no filesystem/process I/O. */
export function createEnvironments(warn: (message: string) => void) {
  let connection: Connection | undefined;
  let unavailable = false;
  function fallback(error: unknown) {
    if (!unavailable)
      warn(
        `pi-env daemon unavailable; using NodeExecutionEnv (no listFiles): ${String(error)}`,
      );
    unavailable = true;
    connection?.close();
  }
  function openLocalDaemon() {
    connection ??= new Connection({ command: [localDaemon()] });
    return connection;
  }
  class LocalEnv extends LocalExecutionEnv {
    override async listFiles(
      ...args: Parameters<LocalExecutionEnv["listFiles"]>
    ) {
      try {
        if (unavailable) throw new Error("Daemon unavailable");
        await openLocalDaemon().info();
      } catch (error) {
        fallback(error);
        return {
          ok: false as const,
          error: new FileError("not_supported", "Local daemon unavailable"),
        };
      }
      return super.listFiles(...args);
    }
  }
  function createEnv(cwd: string): ExecutionEnv {
    if (!unavailable) {
      try {
        return new LocalEnv({ cwd, connection: openLocalDaemon() });
      } catch (error) {
        fallback(error);
      }
    }
    return new NodeExecutionEnv({ cwd });
  }
  const hostEnv = createEnv("/");
  return {
    createEnv,
    hostEnv,
    openLocalDaemon,
    close: () => connection?.close(),
  };
}
export type Environments = ReturnType<typeof createEnvironments>;
