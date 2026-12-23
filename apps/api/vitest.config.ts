import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@parabox/shared': fileURLToPath(
        new URL('../../packages/shared/dist/index.js', import.meta.url),
      ),
      '@parabox/game-engine': fileURLToPath(
        new URL('../../packages/game-engine/dist/index.js', import.meta.url),
      ),
      '@parabox/level-editor': fileURLToPath(
        new URL('../../packages/level-editor/dist/index.js', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
});
