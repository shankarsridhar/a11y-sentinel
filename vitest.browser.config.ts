import { defineConfig } from 'vitest/config';

// Tests that drive a real Chromium against local HTML. Needs the headless
// shell: `node node_modules/playwright/cli.js install --only-shell chromium`.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/browser/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
