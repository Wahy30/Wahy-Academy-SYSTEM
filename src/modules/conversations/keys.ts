// مفاتيح وحدة conversations — ثابتة في الكود. الأسماء المعروضة في الواجهة.
export const CHANNELS = ['whatsapp', 'instagram', 'messenger', 'other'] as const;
export type Channel = (typeof CHANNELS)[number];
export const TEMPLATE_CATEGORIES = ['marketing', 'utility', 'service'] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

/** أسباب منع الإرسال (الفردي والشريحة) — نفس الحارس للاتنين. */
export const SEND_BLOCKS = ['opt_out', 'window_closed', 'us_marketing_block', 'no_whatsapp', 'family_closed'] as const;
export type SendBlock = (typeof SEND_BLOCKS)[number];
export const SEND_BLOCK_LABELS: Record<SendBlock, string> = {
  opt_out: 'طلب ماحدش يتواصل معاه',
  window_closed: 'الشباك مقفول (رسالة حرة ممنوعة — استخدم قالب)',
  us_marketing_block: 'قالب تسويقي لرقم أمريكي برّا الشباك',
  no_whatsapp: 'مفيش رقم واتساب',
  family_closed: 'الكارت مقفول أو متخفي',
};

/** فلاتر الشرائح (CLAUDE.md §6 segments): قائمة ثابتة — ممنوع SQL حر من الواجهة. فلتر جديد = كود جديد يتراجع. */
export const SEGMENT_FILTERS = ['trial_attended_not_subscribed', 'paused_since', 'stopped_since', 'stage_is'] as const;
export type SegmentFilter = (typeof SEGMENT_FILTERS)[number];
export const SEGMENT_FILTER_LABELS: Record<SegmentFilter, string> = {
  trial_attended_not_subscribed: 'حضروا تجربة ومشتركوش في آخر عدد أيام',
  paused_since: 'اشتراكهم موقوف مؤقتًا من عدد أيام',
  stopped_since: 'اشتراكهم موقوف نهائيًا من عدد أيام',
  stage_is: 'في مرحلة معينة',
};

/** وصف الفلتر برقم الأيام الفعلي: «من عدد أيام» ← «من 14 يوم» (QA-I49). من غير رقم صالح بيرجع الوصف العام. */
export function segmentFilterText(key: SegmentFilter, params: Record<string, unknown>): string {
  const base = SEGMENT_FILTER_LABELS[key], d = params.days;
  return typeof d === 'number' && Number.isInteger(d) && d > 0 ? base.replace('عدد أيام', `${d} يوم`) : base;
}

export const SEND_JOB = 'conversations.send';
export const TEST_JOB = 'conversations.testConnection';
export const BROADCAST_JOB = 'conversations.broadcast';
export const LIFECYCLE_JOB = 'conversations.lifecycle';

/** أقصى رسايل في دفعة إرسال شريحة واحدة (حد الـ subrequests في الخطة المجانية 50). */
export const BROADCAST_BATCH = 20;
/** أقصى أسر في شريحة واحدة (المعاينة بتتحسب في طلب واحد). */
export const SEGMENT_MAX = 2000;
/** فحص «مستني رد» كل 5 دقايق: أقصى عدد كروت. */
export const AWAITING_SCAN_LIMIT = 100;
