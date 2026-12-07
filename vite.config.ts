import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFile } from 'node:fs/promises';

/**
 * dev 下 CSS 完整性防护：
 * 编辑器写盘的瞬间，vite watch 可能读到空/半截内容并进入转换缓存，
 * HMR 会把空样式推给浏览器，导致 Tailwind 等全部样式失效、整站布局崩坏
 * （且刷新页面命中缓存仍不恢复）。
 * 此插件在转换入口发现 src 下的 CSS 内容为空时重读磁盘，拿回完整内容再走管道。
 */
function cssIntegrityGuard(): Plugin {
  return {
    name: 'css-integrity-guard',
    enforce: 'pre',
    async transform(code, id) {
      const path = id.split('?')[0].replace(/\\/g, '/');
      if (!path.endsWith('.css') || !path.includes('/src/')) return null;
      if (code.trim() === '') {
        const raw = await readFile(path, 'utf8').catch(() => '');
        if (raw.trim() !== '') {
          return { code: raw, map: null };
        }
      }
      return null;
    }
  };
}

export default defineConfig({
  plugins: [react(), cssIntegrityGuard()],
  base: '/',
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true
      }
    }
  },
  css: {
    preprocessorOptions: {
      less: {
        javascriptEnabled: true
      }
    }
  }
});
