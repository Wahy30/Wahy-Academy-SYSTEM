// Fail-closed outbound guard (pre-deploy gate, 2 Dec 2026; audit t18 high;
// تشديد كلود/أحمد ٢ ديسمبر: default-deny خارج الإنتاج لكل القنوات):
// production is the only environment that reaches real third parties (Meta CAPI/audiences,
// respond.io, Gmail, PayPal live, Google Drive) by default. staging needs the explicit deploy
// opt-in STAGING_OUTBOUND_ENABLED = 'yes'. local reaches nothing real — tests pass their fake
// fetcher through the `injected` flag. Any other or unknown APP_ENV value denies: a mistyped
// or misconfigured environment must never send.
import type { Env } from '../worker/env';

export const stagingOutboundAllowed = (env: Pick<Env, 'APP_ENV' | 'STAGING_OUTBOUND_ENABLED'>, injected = false): boolean => {
  if (env.APP_ENV === 'production') return true;
  if (env.APP_ENV === 'staging') return env.STAGING_OUTBOUND_ENABLED === 'yes';
  if (env.APP_ENV === 'local') return injected; // اختبارات بس، مع fetch وهمي — مفيش اتصال حقيقي
  return false; // بيئة مجهولة أو متغير متكتب غلط = ممنوع الإرسال (fail-closed)
};

// قناة «إنتاج-بس» (Dot 14 / ChatGPT 15، ٣ ديسمبر): Meta (CAPI/audience/live read) وPayPal live وGoogle Drive
// مابتوصلش لأي طرف حقيقي من staging أبدًا — حتى مع STAGING_OUTBOUND_ENABLED='yes'.
// السويتش بيفتح بس القنوات اللي ليها قائمة سماح لكل رسالة (الإيميل وواتساب). local: الاختبارات بس مع fetch وهمي.
export const productionOutboundOnly = (env: Pick<Env, 'APP_ENV'>, injected = false): boolean =>
  env.APP_ENV === 'production' || (env.APP_ENV === 'local' && injected);
