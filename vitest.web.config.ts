import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { odooQweb } from './vite-plugins/odoo-qweb';
export default defineConfig({ plugins: [odooQweb(), react()], test: { name: 'web', environment: 'jsdom', setupFiles: ['./src/web/test-setup.ts'], // اكتشاف بـglob: أي مجلد __tests__ جديد تحت src بيتشغّل تلقائيًا (قبل كده كانت 9 مجلدات مكتوبة بالاسم
    // وsrc/integrations/__tests__ كان بيتخطى في السكوت). استثناء صريح: اختبارات worker مش هنا.
    // بوابة الألوان (test/no-raw-colors.test.ts) بتقرا src من الديسك، فمكانها هنا مش في workerd.
    include: ['src/**/__tests__/**/*.test.{ts,tsx}', 'test/no-raw-colors.test.ts'],
    // نفس السبب: شارد الويب بياخد 77–78 ملف jsdom على رانر 2 vCPU، وتست واجهة واحد
    // (زي trials.test.tsx) عدّى الـ5s في CI وهو بيعدّي في 5s محليًا بفرق بسيط.
    testTimeout: 20000,
    hookTimeout: 20000,
    exclude: ['**/node_modules/**', 'src/worker/**'] } });
