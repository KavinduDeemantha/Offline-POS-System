import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  envDir: '../..',
  plugins: [react(), VitePWA({
    registerType: 'prompt',
    includeAssets: [],
    manifest: {
      name: 'Darimac Offline POS', short_name: 'Darimac POS', description: 'Offline-first clothing store point of sale',
      theme_color: '#142d26', background_color: '#f4f6f2', display: 'standalone', start_url: '/',
      icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
    },
    workbox: { navigateFallback: '/index.html', globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], cleanupOutdatedCaches: true, clientsClaim: true },
    devOptions: { enabled: true, type: 'module' },
  })],
  server: { port: 5173 },
  test: { environment: 'jsdom', setupFiles: './src/test-setup.ts', restoreMocks: true, include: ['src/**/*.{test,spec}.ts'], exclude: ['e2e/**'] },
});
