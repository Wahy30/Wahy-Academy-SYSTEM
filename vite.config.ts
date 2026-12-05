import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import odooTemplates from './scripts/odoo-templates.mjs';

// الواجهة (Cloudflare Pages). في التطوير /api بيروح لـ wrangler dev على 8787.
export default defineConfig({
  plugins: [odooTemplates(), react()],
  build: { outDir: 'dist' },
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
});
