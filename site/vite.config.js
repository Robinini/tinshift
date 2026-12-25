import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Relative base so the built site works under any path (e.g. GitHub Pages
// at https://<user>.github.io/tinshift/).
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, 'index.html'),
        demo: resolve(import.meta.dirname, 'demo.html'),
        editor: resolve(import.meta.dirname, 'editor.html'),
        leaflet: resolve(import.meta.dirname, 'leaflet.html'),
        plain: resolve(import.meta.dirname, 'plain.html'),
      },
    },
    chunkSizeWarningLimit: 1500,
  },
});
