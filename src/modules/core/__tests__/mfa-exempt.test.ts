import { expect, it } from 'vitest';
import { MFA_REQUIRED_ROLES, needsMfa } from '../auth';

/**
 * حارس بند ٨ ديسمبر ٢٠٢٦ (قرار أحمد: التحقق بخطوتين يرجع قبل النشر):
 * الإعفاء من 2FA كان **قايمة أسماء في كود الإنتاج** (`MFA_STAGING_EXEMPT_USERNAMES`)، وفيها `mona` و`hisham`
 * (أدمن حقيقيين). القاعدة اللي الحارس بيثبتها عامة مش «الملف الفلاني ما يحتويش كلمة»:
 *
 * 1. سلوكيًا: البرودكشن بيطلب 2FA على كل دور إجباري **حتى لو إعداد الإعفاء اتنسخ للبرودكشن بالغلط**.
 * 2. إعداديًا: الإعفاء موجود في `[env.staging.vars]` بس، ومش موجود في `[vars]` ولا في `[env.production.vars]`.
 * 3. أسماء الإدارة الحقيقية مش في إعداد الإعفاء أصلاً.
 */
const STAGING = 'qa_acct1,muse_owner,qa_role_admin';

it('البرودكشن بيطلب 2FA على كل دور إجباري حتى لو إعداد الإعفاء موجود', () => {
  for (const username of STAGING.split(',')) {
    for (const role of MFA_REQUIRED_ROLES) {
      expect({ username, role, production: needsMfa({ role, totp_secret_enc: null, username }, 'production', STAGING) })
        .toEqual({ username, role, production: true });
    }
  }
  // و«local» مش ستيدج: الاستثناء مربوط بالبيئة بالاسم، مش بأي بيئة غير برودكشن.
  expect(needsMfa({ role: 'owner', totp_secret_enc: null, username: 'qa_acct1' }, 'local', STAGING)).toBe(true);
});

it('الستيدج بيعفي الأسماء اللي في الإعداد بس', () => {
  expect(needsMfa({ role: 'owner', totp_secret_enc: null, username: 'qa_acct1' }, 'staging', STAGING)).toBe(false);
  expect(needsMfa({ role: 'owner', totp_secret_enc: null, username: 'someone_else' }, 'staging', STAGING)).toBe(true);
  // إعداد فاضي أو مش موجود = مفيش إعفاء لحد
  expect(needsMfa({ role: 'owner', totp_secret_enc: null, username: 'qa_acct1' }, 'staging', '')).toBe(true);
  expect(needsMfa({ role: 'owner', totp_secret_enc: null, username: 'qa_acct1' }, 'staging', undefined)).toBe(true);
});

it('الأدوار الإجبارية: المالك والإدارة والمحاسب بس', () => {
  expect([...MFA_REQUIRED_ROLES].sort()).toEqual(['accountant', 'admin', 'owner']);
  for (const role of ['teacher', 'sales', 'marketing', 'coordinator'] as const) {
    expect(needsMfa({ role, totp_secret_enc: null, username: 'staff' }, 'production')).toBe(false);
  }
});

it('أي حساب مفعّل عليه سر بيتطلب منه كود حتى لو دوره مش إجباري', () => {
  expect(needsMfa({ role: 'teacher', totp_secret_enc: 'sealed', username: 'teacher1' }, 'production')).toBe(true);
});
