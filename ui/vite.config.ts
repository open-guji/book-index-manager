import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import dts from 'vite-plugin-dts';
import { resolve } from 'path';
import { bookIndexApiPlugin } from './server/vite-plugin-api';

/** 数据工作区路径（book-index / book-index-draft 的父目录）；BIM_DATA_WORKSPACE 可覆盖 */
const DATA_WORKSPACE = process.env.BIM_DATA_WORKSPACE || 'D:/workspace';

export default defineConfig(({ mode }) => {
  if (mode === 'lib') {
    return {
      plugins: [
        react(),
        dts({ include: ['src/'], outDir: 'dist', rollupTypes: true }),
      ],
      build: {
        lib: {
          entry: {
            index: resolve(__dirname, 'src/index.ts'),
            storage: resolve(__dirname, 'src/storage-entry.ts'),
            editor: resolve(__dirname, 'src/editor-entry.ts'),
            core: resolve(__dirname, 'src/core-entry.ts'),
            reader: resolve(__dirname, 'src/reader-entry.ts'),
            browse: resolve(__dirname, 'src/browse-entry.ts'),
            common: resolve(__dirname, 'src/common-entry.ts'),
            'variant-supplement': resolve(__dirname, 'src/i18n/variant-supplement.ts'),
          },
          name: 'BookIndexUI',
          formats: ['es', 'cjs'],
          fileName: (format, entryName) => `${entryName}.${format === 'es' ? 'js' : 'cjs'}`,
        },
        rollupOptions: {
          external: [
            'react', 'react-dom', 'react/jsx-runtime',
            /^opencc-js/,
            /^@xyflow\//, /^@dagrejs\//,
            // markdown 链路必须由消费方解析依赖，避免 vite 选 browser condition
            // 把含 document.createElement 的版本打进 dist，触发 SSR 报错
            'react-markdown', 'remark-gfm',
          ],
          output: {
            // 按源码模块输出（不再合并成一个大 index.js），配合 package.json 的 sideEffects:false，
            // 消费方打包器才能按页面只取用到的模块（见 kaiyuanguji-web docs/模块化拆包评估.md）
            preserveModules: true,
            preserveModulesRoot: 'src',
            globals: {
              react: 'React',
              'react-dom': 'ReactDOM',
            },
          },
        },
        outDir: 'dist',
        cssCodeSplit: false,
      },
    };
  }

  return {
    plugins: [
      react(),
      bookIndexApiPlugin(DATA_WORKSPACE),
    ],
    server: {
      proxy: {
        '/api/feedback': {
          target: 'https://www.openguji.com',
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: 'dist-app',
      emptyOutDir: true,
    },
  };
});
