import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The dashboard's own import alias, for its component tests.
  resolve: { alias: { "@": fileURLToPath(new URL("./apps/web", import.meta.url)) } },
  test: {
    include: [
      "apps/*/src/**/*.test.ts",
      "apps/web/lib/**/*.test.ts",
      "apps/web/components/**/*.test.{ts,tsx}",
      "packages/*/src/**/*.test.ts",
    ],
    testTimeout: 20_000,
    // PGlite applies every migration in beforeAll/beforeEach. Under a full parallel run that
    // can take longer than Vitest's 10 s default, and the suite then skips the file.
    hookTimeout: 30_000,
  },
});
