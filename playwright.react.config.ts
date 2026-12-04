// The same dashboard tests against the React frontend (E11): a fixture backend + Vite. Becomes the only config in S11.8.
// `npx playwright test -c playwright.react.config.ts [-g <test name>]`
import { defineConfig } from "@playwright/test";

const API = Number(process.env.E2E_PORT ?? 4799);
const WEB = Number(process.env.E2E_WEB_PORT ?? 4798);
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  workers: 1,
  reporter: [["list"]],
  outputDir: "test-results",
  use: { baseURL: `http://127.0.0.1:${WEB}`, channel: "chrome", headless: true, trace: "retain-on-failure" },
  webServer: [
    {
      command: "node --import tsx e2e/fixture-server.ts",
      url: `http://127.0.0.1:${API}/api/state`,
      reuseExistingServer: false,
      env: { E2E_PORT: String(API), DASHBOARD_ORIGINS: `http://127.0.0.1:${WEB}` },
      timeout: 30_000,
    },
    {
      command: "node ../node_modules/vite/bin/vite.js dev",
      cwd: "frontend",
      url: `http://127.0.0.1:${WEB}/`,
      reuseExistingServer: false,
      env: { FRONTEND_PORT: String(WEB), API_URL: `http://127.0.0.1:${API}` },
      timeout: 60_000,
    },
  ],
});
