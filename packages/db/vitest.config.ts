import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

// Tests run against a throwaway in-memory MongoDB, never MONGODB_URI. Reuse the locally
// installed mongod when present so nothing has to be downloaded.
const systemMongod = "/usr/bin/mongod";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    env: existsSync(systemMongod) ? { MONGOMS_SYSTEM_BINARY: systemMongod } : {},
  },
});
