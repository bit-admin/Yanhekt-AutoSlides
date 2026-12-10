import { defineConfig } from 'vitest/config';

// lib and Index site unit tests.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'site/**/*.test.ts'],
  },
});
