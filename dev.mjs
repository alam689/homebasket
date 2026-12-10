// Start the storefront (:5173) and admin (:5180) dev servers together.
// Open http://localhost:5173 for the store and http://localhost:5173/admin/ for admin.
//
// With a .env file (Postgres settings, see .env.example) this also starts the API server
// (server/, :4000) and the apps keep their data in Postgres. Without one, or with --mock, the
// data stays in the browser, as on the GitHub Pages demo.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'

// Pick up any photos added to storefront/public/products/.
execFileSync(process.execPath, [new URL('./scripts/photos.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')], { stdio: 'inherit' })

const useServer = existsSync(new URL('./.env', import.meta.url)) && !process.argv.includes('--mock')
console.log(useServer ? 'data: Postgres through the API server (server/)' : 'data: in the browser (no .env, or --mock)')

const env = { ...process.env, ...(useServer ? { VITE_API_URL: '/api' } : {}) }
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const apps = [['store', 'storefront'], ['admin', 'admin'], ...(useServer ? [['api', 'server']] : [])]
for (const [name, dir] of apps) {
  const p = spawn(npm, ['run', 'dev'], { cwd: new URL(`./${dir}/`, import.meta.url), shell: true, env })
  const tag = (s) => s.toString().split('\n').filter(Boolean).map((l) => `[${name}] ${l}`).join('\n')
  p.stdout.on('data', (d) => console.log(tag(d)))
  p.stderr.on('data', (d) => console.error(tag(d)))
}
