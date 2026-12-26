import { defineConfig } from 'vite';

const proxy = { '/ws': { target: `ws://127.0.0.1:${process.env.PORT || 8791}`, ws: true } };

export default defineConfig({
  base: './', // the game lives in a folder of a larger site
  build: { target: 'es2022', chunkSizeWarningLimit: 3000 },
  server: { proxy, watch: { ignored: ['**/shots/**', '**/.wrangler/**'] } },
  preview: { proxy },
});
