import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.test.js'],
    globalSetup: ['tests/e2e/setup.js'],
    testTimeout: 120000,
    hookTimeout: 180000,
    fileParallelism: false
  }
});
