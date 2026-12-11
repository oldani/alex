import {
  Connection,
  LocalExecutionEnv,
  localDaemon,
} from "@earendil-works/pi-env";
import {
  NodeExecutionEnv,
  FileError,
  type ExecutionEnv,
} from "./execution-env.ts";

export type Environments = ReturnType<typeof createEnvironments>;
/** One lazy daemon connection per backend. Constructors do no filesystem/process I/O. */
export function createEnvironments(warn: (message: string) => void) {
  let connection: Connection | undefined;
  let unavailable = false;
  function fallback(error: unknown) {
    if (!unavailable)
      warn(
        `pi-env daemon unavailable; using NodeExecutionEnv (no listFiles or file search): ${String(error)}`,
      );
    unavailable = true;
    void connection?.close();
  }
  function openLocalDaemon() {
    // localDaemon() throws on platforms pi-env ships no daemon for.
    connection ??= new Connection({ command: [localDaemon()] });
    return connection;
  }
  /** Whether the daemon runs; the first failure warns and switches new environments to the fallback. */
  async function daemonUp() {
    try {
      if (unavailable) throw new Error("Daemon unavailable");
      // Cached by Connection after the first start, so this is no extra round trip.
      await openLocalDaemon().info();
      return true;
    } catch (error) {
      fallback(error);
      return false;
    }
  }
  const down = () => ({
    ok: false as const,
    error: new FileError("not_supported", "Local daemon unavailable"),
  });
  class LocalEnv extends LocalExecutionEnv {
    override async listFiles(
      ...args: Parameters<LocalExecutionEnv["listFiles"]>
    ) {
      return (await daemonUp()) ? super.listFiles(...args) : down();
    }
    override async openFileSearch(
      ...args: Parameters<LocalExecutionEnv["openFileSearch"]>
    ) {
      return (await daemonUp()) ? super.openFileSearch(...args) : down();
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
    /** The shared daemon connection, for pi-env APIs that need one (terminals, MCP processes). */
    openLocalDaemon,
    close: () => connection?.close(),
  };
}
