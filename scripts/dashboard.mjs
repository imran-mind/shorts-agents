// `npm run dashboard`: builds the frontend, then runs the backend API (127.0.0.1:4788) and the frontend (127.0.0.1:4789)
// together. Ctrl+C (or either one stopping) stops both. NO_OPEN=1 skips opening the browser; --dev runs Vite's dev
// server (hot reload) instead of the built app.
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const dev = process.argv.includes("--dev");
const API_PORT = process.env.API_PORT ?? "4788";
const FRONTEND_PORT = process.env.FRONTEND_PORT ?? "4789";
const vite = join(ROOT, "node_modules", "vite", "bin", "vite.js");
// SHORTS_LOCAL: this runs on your own computer, so Claude uses its Claude login, not an API key (never in the Docker image).
const env = { ...process.env, FRONTEND_PORT, API_URL: `http://127.0.0.1:${API_PORT}`, SHORTS_LOCAL: "1" };

if (!dev) {
  const b = spawnSync(process.execPath, [vite, "build"], { cwd: join(ROOT, "frontend"), stdio: "inherit", env });
  if (b.status !== 0) process.exit(b.status ?? 1);
}
const kids = [
  spawn(process.execPath, ["--import", "tsx", "src/cli.ts", "dashboard", "--port", API_PORT], { cwd: join(ROOT, "backend"), stdio: "inherit", env: { ...env, NO_OPEN: "1" } }),
  spawn(process.execPath, [vite, dev ? "dev" : "preview"], { cwd: join(ROOT, "frontend"), stdio: "inherit", env }),
];
const stop = (code = 0) => {
  for (const k of kids) if (k.exitCode === null) k.kill();
  process.exit(code);
};
for (const k of kids) k.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

const url = `http://127.0.0.1:${FRONTEND_PORT}`;
console.log(`Dashboard: ${url}  (API ${env.API_URL}; local only; Ctrl+C stops both)`);
if (process.env.NO_OPEN !== "1") {
  const cmd = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  setTimeout(() => spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true }).unref(), 1500);
}
