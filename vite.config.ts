import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [react(), VitePWA({
    registerType: 'autoUpdate',
    workbox: { globPatterns: ['**/*.{js,css,html,svg,png,wasm,json}'], maximumFileSizeToCacheInBytes: 12_000_000 },
    manifest: { name: 'MicrOpt', short_name: 'MicrOpt', description: 'Kalorien und Mikronährstoffe erfassen', lang: 'de', display: 'standalone', start_url: '.', background_color: '#f5f6f3', theme_color: '#1f6b4a',
      icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] },
  })],
})
