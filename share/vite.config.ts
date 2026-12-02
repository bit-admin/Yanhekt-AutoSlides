import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The viewer lives under /v1 and is emitted into dist/v1 (/v1/, /v1/assets/*);
// public/_redirects sends /v1/s/<id> to its shell. `npm run build` copies
// public/ to dist/ once, so the root favicons the viewer links to exist (no
// second copy under dist/v1).
// `fs.allow: ['..']` lets the build import the canonical share-link codec from
// the sibling autoslides project.
export default defineConfig({
  base: '/v1/',
  // Compile-time constant: dead-codes every demo branch out of the real build.
  define: { __DEMO__: 'false' },
  plugins: [react()],
  publicDir: false,
  server: {
    fs: { allow: ['..'] },
  },
  build: {
    outDir: 'dist/v1',
    emptyOutDir: true,
  },
});
