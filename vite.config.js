import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // Use injectManifest so we can provide a custom SW that includes
      // both Workbox precaching AND Firebase Cloud Messaging handlers.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['FantaF1_Logo_512.png'],
      injectManifest: {
        // Allow the firebase compat CDN scripts loaded via importScripts
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        // Team logos, race photos and the app logo work offline too
        globPatterns: ['**/*.{js,css,html,webp,png,ico,svg}'],
        // iOS startup images (26 PNGs, one per screen and theme): iOS reads them
        // from the network when the app is added to the Home Screen, they are
        // never needed offline, so they stay out of the install size
        globIgnores: ['splash/**'],
      },
      manifest: {
        // id: the app's identity for the browser. Without it the identity is the
        // start_url, so "/" (the start_url every installed copy already has) keeps
        // already-installed apps the same app instead of a new one. Never change
        // it, nor start_url/scope, without testing an existing install.
        id: '/',
        start_url: '/',
        scope: '/',
        name: 'FantaF1',
        short_name: 'FantaF1',
        description: 'Build your dream Formula 1 team! Predict race podiums, earn points, and compete with friends in the ultimate F1 fantasy game.',
        // theme_color matches the initial <meta name="theme-color"> in index.html
        // (ThemeContext updates that tag at runtime for dark mode).
        // background_color is the Android launch splash and can only be one colour:
        // white, as the HTML splash in light mode and as every install so far.
        theme_color: '#ffffff',
        background_color: '#ffffff',
        lang: 'it',
        dir: 'ltr',
        categories: ['games', 'sports', 'entertainment'],
        display: 'standalone',
        orientation: 'portrait-primary',
        // Long-press on the app icon (Android, desktop Chrome)
        shortcuts: [
          {
            name: 'Schiera la formazione',
            short_name: 'Schiera',
            url: '/lineup',
            icons: [{ src: '/FantaF1_Logo_192.png', sizes: '192x192', type: 'image/png' }]
          },
          {
            name: 'Classifica',
            short_name: 'Classifica',
            url: '/',
            icons: [{ src: '/FantaF1_Logo_192.png', sizes: '192x192', type: 'image/png' }]
          },
          {
            name: 'Risultati Fanta',
            short_name: 'Fanta',
            url: '/history',
            icons: [{ src: '/FantaF1_Logo_192.png', sizes: '192x192', type: 'image/png' }]
          }
        ],
        // "any" and "maskable" kept apart: a maskable icon has extra padding
        // (logo inside the central 80%) so Android can crop it to any shape
        icons: [
          {
            src: '/FantaF1_Logo_192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/FantaF1_Logo_512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/FantaF1_Logo_maskable_512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      }
    })
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          // React e dipendenze core
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          // Firebase
          // (messaging is imported lazily by notificationService: keep it out of the startup chunk)
          'firebase-vendor': ['firebase/app', 'firebase/firestore', 'firebase/auth'],
          // UI Libraries
          'ui-vendor': ['react-bootstrap'],
          // Charts (lazy-loaded with Statistics page)
          'chart-vendor': ['recharts'],
        },
      },
    },
    target: 'es2020',
    chunkSizeWarningLimit: 1000,
  },
})
