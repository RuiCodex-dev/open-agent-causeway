import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "forge/test/**/*.test.ts"],
    environment: "node",
  },
});
