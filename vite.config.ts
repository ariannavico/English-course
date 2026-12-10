/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  build: {
    rollupOptions: {
      output: {
        // Third-party libraries are grouped so they cache well across releases.
        // The didactic content is deliberately NOT grouped: forcing it into one
        // chunk made every page download all of it, so it is left to Rollup,
        // which gives each route only the data that route imports.
        manualChunks(id) {
          if (id.includes("node_modules")) {
            // Firebase is optional + only dynamically imported — keep it in its
            // own chunk so it stays lazy and never bloats the initial load.
            if (id.includes("firebase") || id.includes("@firebase")) return "firebase";
            return "vendor";
          }
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: [],
  },
});
