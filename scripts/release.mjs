// Copies the finished build from dist/ to the repository root, which GitHub Pages serves from the main branch.
import { cpSync, existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = join(root, 'dist')
const generated = ['assets', 'img', 'practic', 'index.html', 'favicon.svg', 'CNAME']

if (!existsSync(join(dist, 'index.html'))) throw new Error('dist/ is missing: run npm run release')
const built = readdirSync(dist)
const unknown = built.filter((name) => !generated.includes(name))
if (unknown.length) throw new Error(`add to "generated" in scripts/release.mjs: ${unknown.join(', ')}`)

for (const name of generated) rmSync(join(root, name), { recursive: true, force: true })
for (const name of built) cpSync(join(dist, name), join(root, name), { recursive: true })
writeFileSync(join(root, '.nojekyll'), '') // serve the files as they are
console.log(`site copied to the repository root: ${built.join(', ')}`)
