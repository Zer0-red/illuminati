import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // (only a worker imports it: found late, it would reload the page)
  optimizeDeps: { include: ['meshoptimizer/simplifier'] },
  build: {
    chunkSizeWarningLimit: 1200,
  },
});
