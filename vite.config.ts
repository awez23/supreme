import { defineConfig, type Connect } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
const legalPages: Connect.NextHandleFunction = (request, _response, next) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  if (/^\/(privacy|terms|data-storage)\/?$/.test(url.pathname))
    request.url = url.pathname.replace(/\/$/, '') + '/index.html' + url.search;
  next();
};
export default defineConfig({
  plugins: [react(), {
    name: 'public-legal-pages',
    configureServer(server) { server.middlewares.use(legalPages); },
    configurePreviewServer(server) { server.middlewares.use(legalPages); },
  }],
  cacheDir: process.env.VITE_CACHE_DIR ?? 'node_modules/.vite-dev',
  optimizeDeps: { include: ['@mui/material/Dialog', '@mui/material/DialogTitle', '@mui/material/DialogContent'] },
  resolve: { alias: { '@supreme/api-client': fileURLToPath(new URL('./src/shared/api/index.ts', import.meta.url)) } },
  server: { port: 5173, strictPort: true },
  build: { rollupOptions: { output: { manualChunks(id) {
    if (id.includes('/node_modules/zod/')) return 'validation';
    if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
  } } } },
});
