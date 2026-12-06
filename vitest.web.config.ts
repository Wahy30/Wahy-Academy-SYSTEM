import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { odooQweb } from './vite-plugins/odoo-qweb';
export default defineConfig({ plugins: [odooQweb(), react()], test: { name: 'web', environment: 'jsdom', setupFiles: ['./src/web/test-setup.ts'], // اكتشاف بـglob: أي مجلد __tests__ جديد تحت src بيتشغّل تلقائيًا (قبل كده كانت 9 مجلدات مكتوبة بالاسم
    // وsrc/integrations/__tests__ كان بيتخطى في السكوت). استثناء صريح: اختبارات worker مش هنا.
    include: ['src/**/__tests__/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', 'src/worker/**'] } });
