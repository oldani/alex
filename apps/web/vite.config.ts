import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { buildRecord } from "./build-record.ts";

export default defineConfig({
  // ESM workers keep unused Pierre backends lazy instead of bundling one large IIFE.
  worker: { format: "es" },
  // Open pages keep loading the previous build's chunks; the build record prunes older ones.
  build: { emptyOutDir: false },
  plugins: [
    buildRecord(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "Alex",
        short_name: "Alex",
        description: "Your coding workspace",
        display: "standalone",
        start_url: "/",
        theme_color: "#ffffff",
        background_color: "#ffffff",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          // The glyph sits inside the maskable safe zone on a full-bleed fill.
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{css,png,woff2}"],
        // Cache scripts when used: precaching every lazy grammar downloads ~17 MiB at startup.
        runtimeCaching: [
          {
            urlPattern: ({ request, sameOrigin }) =>
              sameOrigin &&
              (request.destination === "script" ||
                request.destination === "worker"),
            handler: "CacheFirst",
            options: {
              cacheName: "alex-scripts",
              expiration: { maxEntries: 200, maxAgeSeconds: 30 * 24 * 60 * 60 },
            },
          },
        ],
        // HTML has a per-response CSP nonce and an owner gate; never serve a cached copy.
        navigateFallback: null,
      },
    }),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@plugins": fileURLToPath(new URL("../backend/plugins", import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      ...Object.fromEntries(
        ["/chord", "/owner", "/signin", "/signout", "/artifact-frame"].map(
          (path) => [
            path,
            {
              target: "http://127.0.0.1:3000",
              ws: true,
              changeOrigin: true,
              headers: {
                "x-forwarded-host": "localhost:5173",
                "x-forwarded-proto": "http",
                "x-alex-vite": "1",
              },
            },
          ],
        ),
      ),
    },
  },
});
