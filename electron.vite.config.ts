import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

// LF_OUT=out-test builds the self-test copy into its own folder, so a test build never wipes
// the output of the running `npm run dev` app.
const OUT = process.env['LF_OUT'] || 'out'

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': resolve('src/shared') } },
    build: { outDir: `${OUT}/main` }
  },
  preload: {
    resolve: { alias: { '@shared': resolve('src/shared') } },
    build: { outDir: `${OUT}/preload` }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    // Fixed dev port: the YouTube embed and IndexedDB both depend on a stable http origin.
    server: { host: '127.0.0.1', port: 47821, strictPort: true },
    build: { outDir: `${OUT}/renderer` },
    plugins: [react()]
  }
})
