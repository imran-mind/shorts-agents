// Dashboard end-to-end tests: the built React app (vite preview, with its real CSP) against the fixture backend
// (backend/test/fixture-server.ts: temp data, fake jobs, fake Claude). Uses the installed Chrome; no browser download.
import { defineConfig } from "@playwright/test";

const API = Number(process.env.E2E_PORT ?? 4799);
const WEB = Number(process.env.E2E_WEB_PORT ?? 4798);
const vite = "node ../node_modules/vite/bin/vite.js";
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  workers: 1,
  reporter: [["list"]],
  outputDir: "../test-results",
  use: {
    baseURL: `http://127.0.0.1:${WEB}`,
    channel: "chrome",
    headless: true,
    trace: "retain-on-failure",
    // E18: a fake microphone (Chrome's test tone) that needs no permission prompt, for the voice recorder.
    permissions: ["microphone"],
    launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
  },
  webServer: [
    {
      command: "node --import tsx test/fixture-server.ts",
      cwd: "../backend",
      url: `http://127.0.0.1:${API}/api/auth/me`,
      reuseExistingServer: false,
      env: { E2E_PORT: String(API), DASHBOARD_ORIGINS: `http://127.0.0.1:${WEB}`, E2E_AUTH: "1" }, // login on (E13)
      timeout: 30_000,
    },
    {
      // Its own build folder, so a test run never replaces the dashboard you're using.
      // --bypass-lock: vite refuses a second preview of this project (even on another port) while the dashboard runs.
      command: `${vite} build && ${vite} preview --bypass-lock`,
      url: `http://127.0.0.1:${WEB}/`,
      reuseExistingServer: false,
      env: { FRONTEND_PORT: String(WEB), API_URL: `http://127.0.0.1:${API}`, OUT_DIR: "dist-e2e" },
      timeout: 120_000,
    },
  ],
});
