import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// Discover public workspace code before React downloads. Rendering and data
// stay protected by RequireAuth and the existing server session middleware.
function workspacePreloads() {
  return {
    name: 'workspace-preloads',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        if (!bundle) return;
        const files = new Set();
        const visit = (chunk) => {
          if (!chunk || chunk.type !== 'chunk' || files.has(chunk.fileName)) return;
          files.add(chunk.fileName);
          chunk.imports.forEach((file) => visit(bundle[file]));
        };
        Object.values(bundle).filter((chunk) => ['AdminLayout', 'DashboardHome'].includes(chunk.name)).forEach(visit);
        Object.values(bundle).filter((chunk) => chunk.type === 'chunk' && chunk.isEntry).forEach((chunk) => files.delete(chunk.fileName));
        // Keep this ahead of stylesheets: a classic script placed after a
        // stylesheet waits for that stylesheet, recreating a discovery delay.
        const script = `if (/^\\/app(?:\\/|$)/.test(location.pathname)) { for (const href of ${JSON.stringify([...files].map((file) => '/' + file))}) { const link = document.createElement('link'); link.rel = 'modulepreload'; link.crossOrigin = ''; link.href = href; document.head.append(link); } }`;
        return html.replace('<!-- workspace-preloads -->', `<script>${script}</script>`);
      },
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    workspacePreloads(),
    tailwindcss(), // <--- The new v4 magic
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script-defer',
      includeAssets: ['logo.png', 'logo.webp', 'logo-40.webp', 'logo-52.webp', 'logo-80.webp', 'logo-104.webp', 'favicon-32.webp', 'google-g.webp', 'google-g-40.webp'],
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
            id.includes('@heroui') || id.includes('framer-motion') ||
            id.includes('react-aria') || id.includes('react-stately') || id.includes('@internationalized')
          ) return 'ui-vendor';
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
