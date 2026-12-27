import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { readdirSync, readFileSync } from 'node:fs';
import { examplesPlugin } from './build/examples.js';
import { saveDemoPlugin } from './build/save-demo.js';

const here = import.meta.dirname;
// Shown in the top bar of every page (%VITE_VERSION% in the HTML).
process.env.VITE_VERSION = JSON.parse(readFileSync(resolve(here, '../packages/tinshift/package.json'), 'utf8')).version;
const examples = Object.fromEntries(
  readdirSync(resolve(here, 'examples'))
    .filter((f) => f.endsWith('.html'))
    .map((f) => [`examples/${f.slice(0, -5)}`, resolve(here, 'examples', f)]),
);

// Relative base so the built site works under any path (e.g. GitHub Pages
// at https://<user>.github.io/tinshift/).
export default defineConfig({
  base: './',
  plugins: [examplesPlugin(), saveDemoPlugin()],
  build: {
    rollupOptions: {
      input: {
        index: resolve(here, 'index.html'),
        demo: resolve(here, 'demo.html'),
        editor: resolve(here, 'editor.html'),
        ...examples,
      },
    },
    chunkSizeWarningLimit: 1500,
  },
});
