import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "@fontsource-variable/manrope";
import "./index.css";
import {
  applyBackground,
  readBackground,
  applyBackgroundOpacity,
  readBackgroundOpacity,
} from "./lib/background";
import { applyTheme, readTheme } from "./lib/theme";

applyTheme(readTheme());
applyBackground(readBackground());
applyBackgroundOpacity(readBackgroundOpacity());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
