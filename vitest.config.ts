import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@parabox/shared': fileURLToPath(new URL('./packages/shared/dist/index.js', import.meta.url)),
      '@parabox/game-engine': fileURLToPath(
        new URL('./packages/game-engine/dist/index.js', import.meta.url),
      ),
      '@parabox/level-editor': fileURLToPath(
        new URL('./packages/level-editor/dist/index.js', import.meta.url),
      ),
      '@parabox/api': fileURLToPath(new URL('./apps/api/dist/index.js', import.meta.url)),
      '@parabox/multiplayer': fileURLToPath(
        new URL('./apps/multiplayer/dist/index.js', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: [
      'packages/*/src/**/*.test.ts',
      'packages/*/tests/**/*.test.ts',
      'apps/api/src/**/*.test.ts',
      'apps/multiplayer/src/**/*.test.ts',
      'tests/unit/**/*.spec.ts',
      'tests/integration/**/*.spec.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**', '**/.worktrees/**'],
  },
});
