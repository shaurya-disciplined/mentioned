import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["web/**/*.test.ts", "web/**/*.test.tsx"],
    setupFiles: ["web/src/setup-tests.ts"],
    css: true,
  },
});
