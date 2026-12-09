import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const shared = fileURLToPath(new URL('../shared/src', import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@hb/shared': shared } },
  server: {
    port: 5173,
    fs: { allow: ['..'] },
    // The admin app runs on :5180 under /admin. Proxying it here puts both
    // apps on one origin, so they share the in-browser mock database.
    proxy: { '/admin': { target: 'http://localhost:5180', ws: true } },
  },
})
