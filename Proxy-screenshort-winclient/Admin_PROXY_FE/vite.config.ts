import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'BE_PROXY_')

  return {
    plugins: [react()],
    build: { rollupOptions: { output: { entryFileNames: "assets/admin-[hash].js" } } },
    server: {
      proxy: {
        '^/api(?:/|$)': {
          target: env.BE_PROXY_DEV_TARGET || 'http://127.0.0.1:3070',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api(?=\/|$)/, '') || '/',
        },
      },
    },
  }
})
