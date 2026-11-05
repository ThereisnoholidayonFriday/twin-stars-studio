import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import hermesBridge from "./server/hermesBridge.mjs";
import modelBridge from "./server/modelBridge.mjs";
export default defineConfig({
  plugins: [react(), hermesBridge(), modelBridge()],
  optimizeDeps: { entries: ['index.html'] },
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      ignored: [
        "**/build-cache/**",
        "**/release/**",
        "**/output/**",
        "**/.pnpm-store/**",
        "**/resources/**",
      ],
    },
  },
});
