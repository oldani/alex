import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { fileRoutes } from "filesystem-routing/vite";
import { loadEnv, type ProxyOptions } from "vite";
import { defineConfig } from "vitest/config";
import solid from "@solidjs/vite-plugin";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const backend = new URL(env.ALEX_BACKEND_URL ?? "http://127.0.0.1:3000");
  // The backend refuses requests whose Origin isn't its own, and forwarded
  // loopback requests no relay vouches for: rewrite Origin, add no X-Forwarded-*.
  const forward: ProxyOptions = {
    target: backend.origin,
    changeOrigin: true,
    xfwd: false,
    configure: (proxy) => {
      proxy.on("proxyReq", (request) =>
        request.setHeader("origin", backend.origin),
      );
      proxy.on("proxyReqWs", (request) =>
        request.setHeader("origin", backend.origin),
      );
    },
  };
  const proxy: Record<string, ProxyOptions> = {
    "/chord": { ...forward, ws: true },
    // Hands-free audio, both ways.
    "/voice": { ...forward, ws: true },
    "/owner": forward,
    "/signin": forward,
    // HTML artifacts: the backend serves each version sandboxed, under its own CSP.
    "/artifact-frame": forward,
  };
  return {
    plugins: [
      solid({ start: true, extensions: [".jsx", ".tsx"], diagnostics: true }),
      fileRoutes({ types: true }),
      tailwindcss(),
      {
        // The Solid plugin builds to dist/client and ignores `--outDir`, which Alex uses to stage updates.
        name: "alex:out-dir",
        enforce: "post",
        config: (user) => {
          const out = user.build?.outDir;
          return !out || out === "dist"
            ? {}
            : {
                environments: {
                  client: { build: { outDir: out } },
                  ssr: { build: { outDir: "dist/server-staging" } },
                },
              };
        },
      },
    ],
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
        "@plugins": fileURLToPath(
          new URL("../backend/plugins", import.meta.url),
        ),
      },
    },
    optimizeDeps: { exclude: ["@ui-sdk/core"] },
    worker: { format: "es" },
    // The proxy speaks for the owner: it must never listen beyond loopback.
    server: { host: "127.0.0.1", port: 3001, strictPort: true, proxy },
    preview: { host: "127.0.0.1", port: 3001, strictPort: true, proxy },
    test: {
      environment: "jsdom",
      globals: false,
      setupFiles: ["./vitest-setup.ts"],
      isolate: false,
      passWithNoTests: true,
    },
    build: { target: "esnext", assetsInlineLimit: 0 },
  };
});
