import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), ...(mode === "demo" ? [viteSingleFile()] : [])],
  server: { port: 46382, strictPort: true, proxy: { "/api": { target: "http://127.0.0.1:46381" } } },
  preview: { port: 46383, strictPort: true, proxy: { "/api": { target: "http://127.0.0.1:46381" } } },
  build: {
    outDir: mode === "demo" ? "dist-demo" : "dist",
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
}));
