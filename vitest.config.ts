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
    // ٩ ديسمبر ٢٠٢٦: الافتراضي ٥ ثواني كان بيولّد فليكات timeout على شوارد محمّلة
    // (auth ٥٤٧٣ ملي · billing-credit-note م216 ٥٦٢٥ ملي) — تستات تكامل شغالة، مش بطيئة بطبعها.
    // ١٥ ثانية للـworker/التكامل بس. تستات الواجهة في vitest.web.config.ts سايبة ٥ ثواني.
    testTimeout: 15000,
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    // أداة يدوية بملفات أوراكل خارجية — مش جزء من تستات CI الافتراضية (رِلي المنسق 7:32 م)
    // بوابة الألوان بتقرا الملفات من الديسك (node:fs) — بتشتغل في vitest.web.config.ts مش جوه workerd.
    // استثناء تاني بنفس السبب: أي تست بيقرا ملفات من الديسك بـnode:fs مابيشتغلش جوه workerd (ENOENT)،
    // فمكانه vitest.web.config.ts (jsdom). متشيلوش من هنا من غير ما تنقله هناك.
    // 8 ديسمبر 2026: القاعدة اتوحّدت — كل مجلدات __tests__ تحت src بتاعت الواجهة (jsdom + node:fs)،
    // وهي متسجلة في vitest.web.config.ts. الـinclude 'src/**/*.test.ts' كان بيسحبها للـworker suite كمان،
    // فبتفشل جوه workerd (مفيش readFileSync ولا spawnSync) وهي شغالة في البيئة الصح.
    exclude: [...configDefaults.exclude, 'test/odoo-comparison.test.ts', 'test/no-raw-colors.test.ts',
      // بيشغّل السكريبت في عملية منفصلة (spawnSync) — مش بيشتغل جوه workerd. مكانه vitest.web.config.ts.
      'test/layering-update-guard.test.ts',
      'src/**/__tests__/**'],
    setupFiles: ['./test/apply-migrations.ts'],
  },
});
