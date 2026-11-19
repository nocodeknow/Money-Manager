import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { FullScreenLoadingProvider } from "./components/ui/full-screen-loading-provider";
import { initializePwa } from "./lib/pwa";
import "@fontsource-variable/manrope";
import "./index.css";
import {
  applyBackground,
  readBackground,
  applyBackgroundOpacity,
  readBackgroundOpacity,
} from "./lib/background";
import { applyTheme, readTheme } from "./lib/theme";

// Redirect old bookmarks before mounting auth or loading any ledger data.
if (
  import.meta.env.PROD &&
  window.location.origin === "https://money-manager.sugusuganthan0000.workers.dev"
) {
  window.location.replace(
    `https://money-manager.meegonemad.qzz.io${window.location.pathname}${window.location.search}${window.location.hash}`,
  );
} else {
  initializePwa();
  applyTheme(readTheme());
  applyBackground(readBackground());
  applyBackgroundOpacity(readBackgroundOpacity());

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <FullScreenLoadingProvider>
        <App />
      </FullScreenLoadingProvider>
    </StrictMode>,
  );
}
