import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue()],
  base: './',
  // Prebundle the browser build in development without loading it until a file is read.
  optimizeDeps: { include: ['exceljs'] },
})
