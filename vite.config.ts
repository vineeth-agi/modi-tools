import path from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  server: {
    allowedHosts: true,
    // Optional COOP helps isolate the browsing context. Full COEP is not set by
    // default — require-corp/credentialless can break third-party assets and
    // confuse local tooling; enable only if you need SharedArrayBuffer perf.
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  plugins: [tailwindcss(), tanstackStart(), nitro(), viteReact()],
})
