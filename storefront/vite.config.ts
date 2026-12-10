import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const shared = fileURLToPath(new URL('../shared/src', import.meta.url))

// https://vite.dev/config/
// BASE_PATH is the URL prefix the site is served under: '/' locally,
// '/homebasket/' on GitHub Pages (set by .github/workflows/pages.yml).
const base = process.env.BASE_PATH ?? '/'

export default defineConfig({
  base,
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@hb/shared': shared } },
  server: {
    port: 5173,
    fs: { allow: ['..'] },
    // The admin app runs on :5180 under /admin. Proxying it here puts both
    // apps on one origin, so they share the in-browser mock database.
    // /api is the API server (server/, Postgres), used when VITE_API_URL=/api.
    proxy: {
      '/admin': { target: 'http://localhost:5180', ws: true },
      '/api': { target: `http://127.0.0.1:${process.env.HB_API_PORT ?? 4000}` },
    },
  },
})
