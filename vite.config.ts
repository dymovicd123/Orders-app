import { defineConfig } from 'vite'
import { ordersDarkPalette } from './build/ordersDarkPalette.ts'
import react from '@vitejs/plugin-react'

import { cloudflare } from "@cloudflare/vite-plugin";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), cloudflare()],
  css: { postcss: { plugins: [ordersDarkPalette()] } },
  server: {
    watch: {
      ignored: [
        '**/CLOUDFLARE_CONTINUATION_CONTEXT_STEP*.md',
        '**/MIGRATION_STEP_*.md',
      ],
    },
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        codeSplitting: true,
      },
    },
  },
})
