import { defineConfig } from 'vite';
import { packs } from './tools/packs.js';

const proxy = { '/ws': { target: `ws://127.0.0.1:${process.env.PORT || 8791}`, ws: true } };

export default defineConfig({
  base: './', // the game lives in a folder of a larger site
  plugins: [packs()],
  // one script: the parts split off were a few kB each, and every request counts against a rate limit
  build: { target: 'es2022', chunkSizeWarningLimit: 3000, rolldownOptions: { output: { codeSplitting: false } } },
  server: { proxy, watch: { ignored: ['**/shots/**', '**/.wrangler/**'] } },
  preview: { proxy },
});
