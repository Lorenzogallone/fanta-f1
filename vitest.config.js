// Unit tests (npm test). Separate from vite.config.js so the PWA plugin is not loaded.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.{js,jsx}", "functions/**/*.test.mjs"],
  },
});
