import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    port: 5173,
    proxy: {
      // 把插件 API 代理到 DSH webserver（页面在 5173，插件在 3080）
      '/@dsh-external/dsh-voxel-2d': {
        target: 'http://127.0.0.1:3080',
        changeOrigin: true,
      },
    },
  },
})
