import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const shared = { '@shared': resolve('src/shared') }

export default defineConfig({
  main: {
    resolve: { alias: shared }
  },
  preload: {
    resolve: { alias: shared }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        ...shared
      }
    },
    plugins: [react(), tailwindcss()],
    // electron-vite leaves the page code unminified by default (it was 1.5 MB / 38k lines in 2.1). The page loads
    // from disk, so Vite's 500 kB web warning doesn't apply; the limit still flags a real jump in size.
    build: { minify: true, chunkSizeWarningLimit: 800 }
  }
})
