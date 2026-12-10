import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const shared = fileURLToPath(new URL('../shared/src', import.meta.url))

// Served under /admin/ and reached through the storefront dev server
// (http://localhost:5173/admin/) so both apps share one origin and one mock DB.
// BASE_PATH is the storefront's URL prefix ('/' locally, '/homebasket/' on
// GitHub Pages); the admin app always lives in its admin/ folder.
export default defineConfig({
  base: `${process.env.BASE_PATH ?? '/'}admin/`,
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@hb/shared': shared } },
  server: {
    port: 5180,
    strictPort: true,
    fs: { allow: ['..'] },
    hmr: { clientPort: 5173 },
    proxy: { '/api': { target: `http://127.0.0.1:${process.env.HB_API_PORT ?? 4000}` } },
  },
})
