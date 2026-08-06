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
    // Matches both src/**/foo.test.ts and src/**/__tests__/foo.test.ts
    include: ['src/**/*.{test,spec}.ts'],
  },
});
