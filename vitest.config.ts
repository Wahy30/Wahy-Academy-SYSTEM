import { defineConfig, configDefaults } from 'vitest/config';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

// الاختبارات بتشتغل جوه workerd (Miniflare) على D1 محلي، والـ migrations بتتطبق قبلها.
export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: './wrangler.toml' },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
          // مهمة ٧: seed أسعار staging المؤقتة (الملف نفسه) — التيست بيشغله مرتين ويتأكد إنه مبيكررش.
          TEST_STAGING_SEED: readFileSync('./seeds/staging-prices.sql', 'utf8'),
          TEST_STAGING_REAL_SEED: readFileSync('./seeds/staging-real-prices.sql', 'utf8'),
          // مفتاح عشوائي جديد كل تشغيل — مفيش أي مفتاح متخزن في git.
          TOTP_ENC_KEY: randomBytes(32).toString('base64url'),
        },
      },
    })),
  ],
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    // 9 ديسمبر 2026: ميزانية الوقت الافتراضية (5s تست / 10s هوك) أقل من تكلفة البيئة نفسها.
    // تطبيق الـmigrations على D1 في workerd لوحده بياخد ~5s لكل ملف، والشارد بيشغّل 26 ملف
    // على رانر 2 vCPU، فكانت تستات سليمة بتفشل بـSTACK_TRACE_ERROR (اللي هو في الحقيقة
    // "Hook timed out" — vitest بيبدّل الـstack). الأرقام من CI: 11276ms و10249ms على هوكات
    // billing-ledger-legacy/billing-payroll-hardening، و5025ms على trials.test.tsx.
    // مش تخفيف: مفيش أي assertion اتغيّر، ده بس وقت كافي للبيئة.
    testTimeout: 30000,
    hookTimeout: 30000,
    // أداة يدوية بملفات أوراكل خارجية — مش جزء من تستات CI الافتراضية (رِلي المنسق 7:32 م)
    // بوابة الألوان بتقرا الملفات من الديسك (node:fs) — بتشتغل في vitest.web.config.ts مش جوه workerd.
    // استثناء تاني بنفس السبب: أي تست بيقرا ملفات من الديسك بـnode:fs مابيشتغلش جوه workerd (ENOENT)،
    // فمكانه vitest.web.config.ts (jsdom). متشيلوش من هنا من غير ما تنقله هناك.
    // 8 ديسمبر 2026: القاعدة اتوحّدت — كل مجلدات __tests__ تحت src بتاعت الواجهة (jsdom + node:fs)،
    // وهي متسجلة في vitest.web.config.ts. الـinclude 'src/**/*.test.ts' كان بيسحبها للـworker suite كمان،
    // فبتفشل جوه workerd (مفيش readFileSync ولا spawnSync) وهي شغالة في البيئة الصح.
    exclude: [...configDefaults.exclude, 'test/odoo-comparison.test.ts', 'test/no-raw-colors.test.ts',
      'src/**/__tests__/**'],
    setupFiles: ['./test/apply-migrations.ts'],
  },
});
