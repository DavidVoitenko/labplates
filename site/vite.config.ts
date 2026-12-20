import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    fs: {
      allow: ['..'],
    },
  },
  build: {
    outDir: '../site-dist',
    emptyOutDir: true,
  },
});
