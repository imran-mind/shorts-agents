// The dashboard: React + Vite on 127.0.0.1:4789. /api and /media go to the backend API (127.0.0.1:4788) through
// Vite's proxy, so the browser sees one origin (architecture.md). API_URL changes the backend address.
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const PORT = Number(process.env.FRONTEND_PORT ?? 4789);
const API = process.env.API_URL ?? "http://127.0.0.1:4788";
const OUT = process.env.OUT_DIR ?? "dist";
// DASHBOARD_HOSTS: host names a tunnel serves this app under (e.g. dash.example.com); Vite refuses other Host headers.
const hosts = (process.env.DASHBOARD_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean);
// The proxy rewrites Host to the API's own and adds no forwarding headers, so the API still sees a local client.
const proxy = { "/api": { target: API, changeOrigin: true }, "/media": { target: API, changeOrigin: true } };
// Production build only (dev needs React's inline refresh script).
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; " +
  "img-src 'self' data: https://i.ytimg.com https://yt3.ggpht.com https://yt3.googleusercontent.com; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@contract": fileURLToPath(new URL("../backend/src/api/types.ts", import.meta.url)) } },
  server: { host: "127.0.0.1", port: PORT, strictPort: true, proxy },
  preview: { host: "127.0.0.1", port: PORT, strictPort: true, proxy, allowedHosts: hosts, headers: { "content-security-policy": CSP, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" } },
  build: { outDir: OUT, emptyOutDir: true },
});
