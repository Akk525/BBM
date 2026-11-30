import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [tsconfigPaths()],
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    // Integration tests share one Postgres database and reset it between tests.
    fileParallelism: false,
    setupFiles: ["tests/setup.ts"],
    include: [
      "tests/**/*.test.ts",
      ...(process.env.WORKSPACE_EXTENDED_ACCEPTANCE === "1" ? ["tests/**/*.acceptance.ts"] : []),
    ],
  },
});
