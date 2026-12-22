import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // Host tests stream replies in real time.
    testTimeout: 30_000,
    include: ["test/**/*.test.ts"],
    clearMocks: true,
    restoreMocks: true,
  },
});
