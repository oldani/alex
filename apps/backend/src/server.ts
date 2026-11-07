import { createApp } from "./app.js";
import { readConfig } from "./config.js";
try {
  const config = readConfig(process.env);
  const app = await createApp(config);
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      void app.close().catch((error) => {
        app.log.error(error);
        process.exitCode = 1;
      });
    });
  }
  try {
    await app.listen({ host: config.host, port: config.port });
  } catch (error) {
    await app.close();
    throw error;
  }
} catch (error) {
  process.stderr.write(
    (error instanceof Error ? error.stack : String(error)) + "\n",
  );
  process.exitCode = 1;
}
