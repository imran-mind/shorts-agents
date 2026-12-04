// Dashboard end-to-end tests (owner-approved 2026-12-04). Uses the installed Chrome; no browser download.
import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 4799);
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  workers: 1,
  reporter: [["list"]],
  outputDir: "data/e2e-results",
  use: { baseURL: `http://127.0.0.1:${PORT}`, channel: "chrome", headless: true, trace: "retain-on-failure" },
  webServer: {
    command: `node --import tsx e2e/fixture-server.ts`,
    url: `http://127.0.0.1:${PORT}/api/state`,
    reuseExistingServer: false,
    env: { E2E_PORT: String(PORT) },
    timeout: 30_000,
  },
});
