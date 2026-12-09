// Start the storefront (:5173) and admin (:5180) dev servers together.
// Open http://localhost:5173 for the store and http://localhost:5173/admin/ for admin.
import { spawn } from 'node:child_process'

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
for (const [name, dir] of [['store', 'storefront'], ['admin', 'admin']]) {
  const p = spawn(npm, ['run', 'dev'], { cwd: new URL(`./${dir}/`, import.meta.url), shell: true })
  const tag = (s) => s.toString().split('\n').filter(Boolean).map((l) => `[${name}] ${l}`).join('\n')
  p.stdout.on('data', (d) => console.log(tag(d)))
  p.stderr.on('data', (d) => console.error(tag(d)))
}
