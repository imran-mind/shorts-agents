// E20: one entry for the whole site: the landing page ships with it; sign-in, legal and the dashboard load as chunks.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Root } from "./app/Root.tsx";
import { moveLegacyHash } from "./app/router.ts";
import "./ui/fonts.css";

moveLegacyHash();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
