import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(), // <--- The new v4 magic
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['logo.png'],
      workbox: {
        // Google redirects are navigations too. They must reach Express,
        // never the cached SPA shell (including when returning from Google).
        navigateFallbackDenylist: [/^\/api(?:\/|$)/],
        // Default 2 MiB cap rejects our vendor chunks; raise it so Workbox
        // precaches them instead of failing the Vercel build.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        // Install the public shell only. Workspace/chart/export modules are
        // cached on demand, so registration does not compete with navigation.
        globPatterns: ['**/index-*.js', '**/react-vendor-*.js', '**/icons-*.js', '**/*.{html,css,ico,png,svg}'],
        runtimeCaching: [{
          urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/') && url.pathname.endsWith('.js'),
          handler: 'CacheFirst',
          options: { cacheName: 'velocity-static-modules', cacheableResponse: { statuses: [200] }, expiration: { maxEntries: 80, maxAgeSeconds: 30 * 86400 } },
        }],
      },
      manifest: {
        name: 'Velocity Tours',
        short_name: 'Velocity',
        description: 'Track bookings and expenses for Velocity Tours',
        theme_color: '#000000',
        background_color: '#000000',
        icons: [
          {
            src: 'logo.png',
            sizes: '159x155',
            type: 'image/png'
          }
        ]
      }
    })
  ],
  // Development equivalent of client/vercel.json's production API proxy.
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:5000",
        changeOrigin: true,
        secure: false,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('exceljs')) return 'exceljs';
          if (id.includes('lucide-react')) return 'icons';
          if (id.includes('recharts') || id.includes('d3-')) return 'charts';
          if (
            id.includes('@heroui') ||
            id.includes('framer-motion') ||
            id.includes('react-aria') ||
            id.includes('react-stately') ||
            id.includes('@internationalized')
          ) {
            return 'ui-vendor';
          }
          if (id.includes('react-dom') || id.includes('react-router') || id.includes('/react/') || id.includes('scheduler')) {
            return 'react-vendor';
          }
          // Route-only dependencies must not enter one forced startup chunk.
          return undefined;
        },
      },
    },
  },
})
