import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope";
import "../index.css";
import { LoadingState } from "../components/ui/loading-state";
import { applyTheme, parseTheme } from "../lib/theme";

// Local-only harness that keeps the startup animation on screen indefinitely.
// Open /initial-loading-preview.html in the Vite dev server; add ?theme=dark or ?theme=glass.
const params = new URLSearchParams(window.location.search);
applyTheme(parseTheme(params.get("theme")));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LoadingState fullScreen label="Loading your ledger…" />
  </StrictMode>,
);
