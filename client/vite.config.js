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
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'masked-icon.svg'],
      workbox: {
        // Google redirects are navigations too. They must reach Express,
        // never the cached SPA shell (including when returning from Google).
        navigateFallbackDenylist: [/^\/api(?:\/|$)/],
        // Default 2 MiB cap rejects our vendor chunks; raise it so Workbox
        // precaches them instead of failing the Vercel build.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
      manifest: {
        name: 'Velocity Expense Tracker',
        short_name: 'Velocity',
        description: 'Track bookings and expenses for Velocity Tours',
        theme_color: '#3C50E0',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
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
          return 'vendor';
        },
      },
    },
  },
})
