import { expect, it } from 'vitest';
import { MFA_REQUIRED_ROLES, isProductionEnv, mfaExemptMisconfigured, mfaStagingExempt, needsMfa } from '../auth';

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

// ٩ ديسمبر ٢٠٢٦: الشرط في الكود صريح `APP_ENV === 'staging' && !isProduction`، والبوابة المستقلة دي بتثبت
// إن أي قيمة غير "staging" بالحرف (غلطة كتابة، مسافة، حالة حروف، أو "prod") مش بتفتح الإعفاء.
it('أي APP_ENV غير "staging" بالحرف مش بيفتح الإعفاء — حتى لو الإعداد موجود', () => {
  for (const appEnv of ['production', 'Production', 'production ', 'prod', 'PROD', 'local', '', undefined]) {
    expect({ appEnv, exempt: mfaStagingExempt('qa_acct1', appEnv, STAGING) }).toEqual({ appEnv, exempt: false });
  }
  expect(mfaStagingExempt('qa_acct1', 'staging', STAGING)).toBe(true);
});

it('isProductionEnv: إنتاج بالحرف بس، وأي حاجة تانية مش إنتاج', () => {
  expect(isProductionEnv('production')).toBe(true);
  for (const appEnv of ['staging', 'local', 'Production', 'prod', '', undefined]) expect(isProductionEnv(appEnv)).toBe(false);
});

it('إعفاء متظبط في بيئة إنتاج = إعداد غلط باين (ده اللي الحارس بيفشل البناء عليه)', () => {
  expect(mfaExemptMisconfigured('production', STAGING)).toBe(true);
  expect(mfaExemptMisconfigured('production', '  ')).toBe(false);
  expect(mfaExemptMisconfigured('production', undefined)).toBe(false);
  expect(mfaExemptMisconfigured('staging', STAGING)).toBe(false);
  expect(mfaExemptMisconfigured('local', STAGING)).toBe(false);
});
