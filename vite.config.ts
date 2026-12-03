import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import workflowDev from './server/workflowDev.mjs';
export default defineConfig({
  plugins: [react(), workflowDev()],
  resolve: { dedupe: ['react', 'react-dom'] },
  optimizeDeps: { entries: ['index.html'] },
  build: { rollupOptions: { input: { main: 'index.html', inspiration: 'inspiration.html' } } },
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
