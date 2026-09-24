import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Server-only modules (llm.ts, supabase/service.ts) import the
      // `server-only` marker. Next resolves it to an empty module under the
      // `react-server` condition; vitest doesn't set that condition, so it
      // would resolve to the throwing client build and fail any test that
      // transitively imports them. Point at the package's own empty build so
      // tests match server semantics rather than stubbing it out.
      'server-only': fileURLToPath(
        new URL('./node_modules/server-only/empty.js', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    // src/ app + lib tests, worker/ tests, and the browser extension's pure
    // modules (same __tests__ convention).
    include: [
      'src/**/*.{test,spec}.ts',
      'worker/**/*.{test,spec}.ts',
      'extension/src/**/*.{test,spec}.ts',
    ],
  },
});
