import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';
import { lector, VERSION_LECTOR } from './lector.vite.ts';
import paquete from './package.json' with { type: 'json' };

export default defineConfig({
  // Rutas relativas: funciona en cualquier carpeta de GitHub Pages.
  base: './',
  define: { __VERSION__: JSON.stringify(paquete.version), __LECTOR__: JSON.stringify(VERSION_LECTOR) },
  test: { include: ['pruebas/*.test.ts'] },
  plugins: [
    lector(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['iconos/*.png', 'demo/*'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2}'],
        // El lector de tickets no se descarga al instalar, sino al usarlo (src/lectura/archivos.ts).
        globIgnores: ['lector/**'],
        runtimeCaching: [
          { urlPattern: /\/lector\/[^?]+$/, handler: 'CacheFirst', options: { cacheName: 'archivo-lector' } },
          // Fuera de la instalación: si no, cada comprobación mensual pediría actualizar la app.
          { urlPattern: /\/vigilancia\.json$/, handler: 'NetworkFirst', options: {
            cacheName: 'archivo-vigilancia',
            networkTimeoutSeconds: 8,
            // Sin conexión y sin haberlo descargado nunca: no es un error, solo no se sabe.
            plugins: [{ handlerDidError: async () => Response.json(null) }],
          } },
        ],
        cleanupOutdatedCaches: true,
      },
      manifest: {
        id: './',
        name: 'Archivo de compras y garantías',
        short_name: 'Archivo',
        description: 'Guarda tus compras y te dice hasta cuándo puedes devolverlas y reclamar.',
        lang: 'es',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#ffffff',
        icons: [
          { src: 'iconos/icono-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'iconos/icono-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'iconos/icono-adaptable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
