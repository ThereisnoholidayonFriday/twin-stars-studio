import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import hermesBridge from "./server/hermesBridge.mjs";
export default defineConfig({
  plugins: [react(), hermesBridge()],
  server: { port: 5173, strictPort: true },
});
