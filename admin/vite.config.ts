import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const shared = fileURLToPath(new URL('../shared/src', import.meta.url))

// Served under /admin/ and reached through the storefront dev server
// (http://localhost:5173/admin/) so both apps share one origin and one mock DB.
export default defineConfig({
  base: '/admin/',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@hb/shared': shared } },
  server: {
    port: 5180,
    strictPort: true,
    fs: { allow: ['..'] },
    hmr: { clientPort: 5173 },
  },
})
