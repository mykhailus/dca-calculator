import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset paths, so the build works from a GitHub Pages project URL
  // (https://<user>.github.io/dca-calculator/) as well as from any other folder.
  base: './',
  test: {
    include: ['src/**/*.test.ts'],
  },
});
