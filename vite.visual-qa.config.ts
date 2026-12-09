import { fileURLToPath } from 'node:url';
import { mergeConfig, defineConfig } from 'vite';
import base from './vite.config';

const root = fileURLToPath(new URL('.', import.meta.url));

export default mergeConfig(base, defineConfig({
  build: {
    rollupOptions: {
      input: {
        app: root + 'index.html',
        visualQa: root + 'visual-qa.html',
      },
    },
  },
}));
