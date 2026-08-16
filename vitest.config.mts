import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    // src/ app + lib tests and worker/ tests (same __tests__ convention).
    include: ['src/**/*.{test,spec}.ts', 'worker/**/*.{test,spec}.ts'],
  },
});
