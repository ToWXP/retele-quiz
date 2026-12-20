import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' => the same build works on a custom domain, on user.github.io/repo/ and from a subfolder.
export default defineConfig({
  base: './',
  plugins: [react()],
})
