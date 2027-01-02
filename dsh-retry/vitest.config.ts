import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // Host tests wait out real bounded backoff delays.
    testTimeout: 60_000,
    include: ["test/**/*.test.ts"],
    clearMocks: true,
    restoreMocks: true,
  },
});
