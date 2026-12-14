import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { neteaseMiddleware } from './server/netease.mjs';
import { qqMiddleware } from './server/qq.mjs';
import { kugouMiddleware } from './server/kugou.mjs';
import { spotifyMiddleware } from './server/spotify.mjs';

/** 本地平台代理：浏览器不能直连各音乐站（CORS / 需要签名），统一由 dev server 转发 */
function platformProxy(): Plugin {
  return {
    name: 'annai-platform-proxy',
    configureServer(server) {
      server.middlewares.use('/api/netease', neteaseMiddleware);
      server.middlewares.use('/api/qq', qqMiddleware);
      server.middlewares.use('/api/kugou', kugouMiddleware);
      server.middlewares.use('/api/spotify', spotifyMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/netease', neteaseMiddleware);
      server.middlewares.use('/api/qq', qqMiddleware);
      server.middlewares.use('/api/kugou', kugouMiddleware);
      server.middlewares.use('/api/spotify', spotifyMiddleware);
    },
  };
}

export default defineConfig({
  // Electron 用 file:// 加载 dist 时需要相对路径
  base: './',
  plugins: [react(), tailwindcss(), platformProxy()],
  // shadcn / React Bits 的源码用 @/ 前缀引用，这里要能解析
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: Number(process.env.PORT) || 3000,
    host: '0.0.0.0',
    // 允许通过 cloudflared / ngrok 之类的隧道域名访问，否则会 403
    allowedHosts: ['.trycloudflare.com', '.ngrok-free.app', '.ngrok.io', '.loca.lt', '.lhr.life', '.localhost.run', '.serveo.net', '.serveousercontent.com', '.tunnelmole.net', 'localhost'],
    watch: {
      // 会话文件、构建产物每写一次都会让 Vite 整页刷新，必须排除
      ignored: ['**/.netease-sessions.json', '**/dist/**', '**/node_modules/**'],
    },
  },
  preview: {
    port: Number(process.env.PORT) || 3000,
    host: '0.0.0.0',
    // 预览（打包产物）也可能挂在隧道后面，同样要放行
    allowedHosts: ['.trycloudflare.com', '.ngrok-free.app', '.ngrok.io', '.loca.lt', '.lhr.life', '.localhost.run', '.serveo.net', '.serveousercontent.com', '.tunnelmole.net', 'localhost'],
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    assetsDir: 'assets',
  },
});