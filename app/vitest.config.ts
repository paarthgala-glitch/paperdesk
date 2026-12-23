import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Use `// @vitest-environment jsdom` in files that need a DOM.
export default defineConfig({
  plugins: [react()],
  test: { environment: "node", include: ["src/**/*.test.{ts,tsx}", "worker/**/*.test.ts", "server/**/*.test.ts"] },
});
