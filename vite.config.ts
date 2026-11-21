import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import workflowDev from './server/workflowDev.mjs';
export default defineConfig({
  plugins: [react(), workflowDev()],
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
