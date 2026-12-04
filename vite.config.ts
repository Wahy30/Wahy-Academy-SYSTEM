import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { odooQweb } from './vite-plugins/odoo-qweb';

// الواجهة (Cloudflare Pages). في التطوير /api بيروح لـ wrangler dev على 8787.
export default defineConfig({
  plugins: [odooQweb(), react()],
  // كود أودو المنقول بيستورد بمسارات أودو نفسها (@web/…) — الألياس بيخلي الملفات تفضل زي ما هي
  resolve: { alias: { '@web': fileURLToPath(new URL('./src/odoo-ported/web', import.meta.url)), '@odoo/inline': fileURLToPath(new URL('./src/odoo-ported/inline-templates.js', import.meta.url)) } },
  // طبقة ستايل أودو بتستورد بمسارات أودو نفسها (scss/…، lib/bootstrap/scss/…)
  css: {
    preprocessorOptions: {
      scss: {
        loadPaths: [
          fileURLToPath(new URL('./src/odoo-ported/web', import.meta.url)),
          fileURLToPath(new URL('./src/odoo-ported/web/lib/bootstrap/scss', import.meta.url)),
        ],
        // أودو وبوتستراب بيستخدموا @import القديم؛ مش هنعيد كتابة 700 ملف
        silenceDeprecations: ['import', 'global-builtin', 'color-functions', 'mixed-decls'],
        quietDeps: true,
      },
    },
  },
  build: { outDir: 'dist' },
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
});
