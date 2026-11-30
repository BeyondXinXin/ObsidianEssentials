import { build } from 'esbuild'
import { mkdir, copyFile, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
await mkdir('dist', { recursive: true })
const themeHash = createHash('sha256').update(await readFile('theme/theme.css')).digest('hex')
await build({
  entryPoints: ['src/main.ts'], bundle: true, external: ['obsidian', 'node:*'], platform: 'node',
  format: 'cjs', target: 'es2022', minify: true, outfile: 'dist/main.js',
  loader: { '.css': 'text' }, define: { BUNDLED_THEME_HASH: JSON.stringify(themeHash) },
})
await copyFile('../manifest.json', 'dist/manifest.json')
for (const file of ['styles.css', 'LICENSE-MPL-2.0.txt']) await copyFile(file, 'dist/' + file)
for (const file of ['main.js', 'styles.css']) await copyFile('dist/' + file, '../' + file)
