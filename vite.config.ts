import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => {
  let resolvedOutDir = path.resolve(ROOT_DIR, 'dist');
  const configuredBase = process.env.VITE_BASE_PATH?.trim();
  let base = './';
  if (configuredBase) {
    const basePath = configuredBase === '/' ? '/' : `/${configuredBase.replace(/^\/+|\/+$/g, '')}/`;
    base = basePath;
  }
  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'icon-maskable.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: './',
          name: 'SHOP CONNECT',
          short_name: 'SHOPCONNECT',
          description:
            'Créez votre boutique en ligne, publiez vos produits, discutez avec vos clients et gérez vos commandes avec paiement à la livraison.',
          lang: 'fr',
          start_url: './',
          scope: './',
          display: 'standalone',
          orientation: 'portrait',
          theme_color: '#059669',
          background_color: '#0f172a',
          categories: ['shopping', 'business'],
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-stylesheets',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-webfonts',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      // Copies src/assets into outDir and adds GitHub Pages static SPA files (.nojekyll + 404.html).
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        configResolved(config) {
          resolvedOutDir = path.resolve(ROOT_DIR, config.build.outDir);
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const srcAssets = path.resolve(ROOT_DIR, 'src/assets');
          const outAssets = path.resolve(resolvedOutDir, 'src/assets');
          if (fs.existsSync(resolvedOutDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, outAssets, {recursive: true, force: true});
          }
          if (fs.existsSync(resolvedOutDir)) {
            fs.writeFileSync(path.resolve(resolvedOutDir, '.nojekyll'), '');
            const outIndex = path.resolve(resolvedOutDir, 'index.html');
            const out404 = path.resolve(resolvedOutDir, '404.html');
            if (fs.existsSync(outIndex)) {
              fs.copyFileSync(outIndex, out404);
            }
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(ROOT_DIR, '.'),
      },
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 30,
              },
              {
                name: 'vendor-firebase-firestore',
                test: /node_modules[\\/]@firebase[\\/]firestore[\\/]/,
                priority: 25,
                maxSize: 380000,
              },
              {
                name: 'vendor-firebase',
                test: /node_modules[\\/](firebase|@firebase)[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-motion',
                test: /node_modules[\\/](motion|framer-motion)[\\/]/,
                priority: 15,
              },
              {
                name: 'vendor-icons',
                test: /node_modules[\\/](lucide-react|qrcode\.react)[\\/]/,
                priority: 15,
              },
              {
                name: 'vendor',
                test: /node_modules[\\/]/,
                priority: 5,
              },
              {
                name: 'app-account-views',
                test: /src[\\/]components[\\/](ProfileView|MerchantDashboard|AdminDashboard|AdminSubscriptionsPanel|SubscriptionView|AuthModal)/,
                priority: 12,
                maxSize: 400000,
              },
              {
                name: 'app-commerce-views',
                test: /src[\\/]components[\\/](PublishView|MessagesView|ServicesModal|GrandesBoutiquesModal|CartCheckoutDrawer|TikTokVideoFeed)/,
                priority: 12,
                maxSize: 400000,
              },
            ],
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
