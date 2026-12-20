import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The page source is src/index.html: the index.html in the repository root is the built site (see scripts/release.mjs).
// base './' => the same build works on a custom domain, on user.github.io/repo/ and from a subfolder.
export default defineConfig({
  root: 'src',
  base: './',
  publicDir: '../public',
  build: { outDir: '../dist', emptyOutDir: true },
  server: { fs: { allow: ['..'] } },
  plugins: [react()],
})
