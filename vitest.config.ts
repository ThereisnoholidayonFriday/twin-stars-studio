import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(viteConfig, defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'ui-unit',
          include: ['src/**/*.{test,spec}.{js,cjs,mjs,ts,cts,mts,jsx,tsx}'],
          testTimeout: 5000,
        },
      },
      {
        extends: true,
        test: {
          name: 'desktop-integration',
          include: ['tests/**/*.{test,spec}.{js,cjs,mjs,ts,cts,mts,jsx,tsx}'],
          // Real filesystem, SQLite, native decoders and subprocess setup vary on
          // hosted Windows. Explicit per-case budgets and performance assertions
          // still apply; ordinary UI unit tests retain their five-second budget.
          testTimeout: 30000,
          hookTimeout: 30000,
        },
      },
    ],
  },
}));
