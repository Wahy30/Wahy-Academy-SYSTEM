import { expect, it } from 'vitest';
import { MFA_REQUIRED_ROLES, MFA_STAGING_EXEMPT_USERNAMES, needsMfa } from '../auth';

/**
 * حارس WAHY-QA-016 (٨ ديسمبر ٢٠٢٦): الشاشة كانت بتقول «مطلوب أول دخول» لحساب معفى على الستيدج.
 * القرار: الاستثناءات تفضل، والحقيقة تبان في الشاشة.
 *
 * الحارس **سلوكي مش نصّي**: بيسأل نفس الدالة اللي بتفرض القاعدة، لكل اسم في قائمة الاستثناء.
 * لو حد نقل الشرط أو غيّر اسم المتغير أو خلى الاستثناء يسري على البرودكشن، ده بيفشل.
 * حارس بيدوّر على `appEnv === 'staging'` في النص بيموت أول rename ويعدّي أخضر وهو مش بيفحص حاجة.
 */
it('كل اسم في قائمة استثناء الستيدج بيتطلب عليه 2FA على البرودكشن', () => {
  expect(MFA_STAGING_EXEMPT_USERNAMES.length).toBeGreaterThan(0);
  for (const username of MFA_STAGING_EXEMPT_USERNAMES) {
    for (const role of MFA_REQUIRED_ROLES) {
      expect({ username, role, production: needsMfa({ role, totp_secret_enc: null, username }, 'production') })
        .toEqual({ username, role, production: true });
    }
    // ونفس الاسم على الستيدج: معفى (ده السبب اللي الـQA شافه).
    expect(needsMfa({ role: 'owner', totp_secret_enc: null, username }, 'staging')).toBe(false);
    // و«local» مش ستيدج — الاستثناء مربوط بالبيئة بالاسم مش بأي بيئة غير برودكشن.
    expect(needsMfa({ role: 'owner', totp_secret_enc: null, username }, 'local')).toBe(true);
  }
});

it('الاستثناء مش بيسرّب: أي اسم برّه القائمة بيتطلب على الستيدج', () => {
  expect(needsMfa({ role: 'owner', totp_secret_enc: null, username: 'someone_else' }, 'staging')).toBe(true);
  expect(needsMfa({ role: 'admin', totp_secret_enc: null, username: 'qa_admin2' }, 'staging')).toBe(true);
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
