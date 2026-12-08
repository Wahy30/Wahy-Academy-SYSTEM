// درجات الوسم/الحالة كأنواع بس في ملف .ts: مشترك مع الطبقة المشتركة (worker) من غير استيراد مكوّنات .tsx.
export type SubscriptionTone = 'active' | 'paused' | 'stopped';
export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

/** أحجام الشارة (قرار ٨ ديسمبر ٢٠٢٦): sm = خلية جدول أو صف قايمة · md = هيدر سجل أو عنوان كارت · count = عدّاد رقمي. */
export type BadgeSize = 'sm' | 'md' | 'count';
/** soft = الافتراضي في كل مكان · solid = محجوز لحالة السجل في هيدره بس (واحدة في الصفحة). */
export type BadgeEmphasis = 'soft' | 'solid';

/** درجة المستند في أودو 14: مسودة · صادرة · ملغاة. */
export type DocumentTone = 'draft' | 'posted' | 'cancel';
/** حالات طلب الدفع. */
export type RequestTone = 'pending' | 'confirmed' | 'rejected';
/** كل درجات الحالة في السيستم — عائلات الحالات بتتحوّل كلها لخمس درجات (قرار 8 ديسمبر 2026). */
export type StatusTone = BadgeTone | 'success-soft' | DocumentTone | RequestTone | SubscriptionTone;
/**
 * الخريطة الواحدة: الحالة → الدرجة. القاعدة: الدرجة بتعني الحالة مش الشاشة، ومفيش حالة من غير درجة.
 * الاشتراكات (قرار أحمد 7 ديسمبر 2026): نشط أخضر · موقوف مؤقتًا أصفر · موقوف أحمر — محمي بتست.
 */
export const TONE_OF: Record<StatusTone, BadgeTone> = {
  success: 'success', 'success-soft': 'success', warning: 'warning', danger: 'danger', info: 'info', neutral: 'neutral',
  // «مسودة» محايد رمادي (قرار ٨ ديسمبر ٢٠٢٦): السيان #17a2b8 كان لون سادس برّه الخمسة،
  // والأزرق المعلوماتي مش معناها — «مسودة» = لسه مش حاجة، والرمادي هو ده بالظبط.
  // «ملغاة» خطر أحمر (قرار أحمد ٧ ديسمبر ٢٠٢٦، مؤكد ٨ ديسمبر): نفس أحمر «مرفوضة» و«موقوف» — متوحّدوش على رمادي.
  draft: 'neutral', posted: 'success', cancel: 'danger',
  pending: 'warning', confirmed: 'success', rejected: 'danger',
  active: 'success', paused: 'warning', stopped: 'danger',
};
/** درجة الحالة النشطة في هيدر السجل (باتش ب): الحالة اللي مش في الخريطة بترجع undefined،
 *  فالهيدر بيفضل بلون البراند زي الأول بدل ما يدّعي درجة مش معروفة. */
export const headerTone = (state?: string | null): BadgeTone | undefined =>
  state && state in TONE_OF ? TONE_OF[state as StatusTone] : undefined;
/** أي حالة مش في الخريطة بترجع محايد — ومفيش حالة في الشاشات من غير درجة. */
export const badgeTone = (tone?: StatusTone | null): BadgeTone => (tone ? TONE_OF[tone] : 'neutral');
