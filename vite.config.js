import { defineConfig } from 'vite';

// Dev/preview servers must be reachable through the sandbox preview proxy,
// so we bind to every interface and allow any forwarded host.
export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    hmr: false,
    // Никакого кэша: браузер всегда получает свежие модули, иначе можно
    // играть в старую сборку и не видеть новых объектов на карте.
    headers: { 'Cache-Control': 'no-store, must-revalidate' },
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
    allowedHosts: true,
    headers: { 'Cache-Control': 'no-store, must-revalidate' },
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 4000,
  },
});
