// مفاتيح وحدة pipeline — ثابتة في الكود، والأسماء المعروضة من settings (labels.<catalog>.<key>).
// ممنوع منطق على الاسم العربي. مفتاح جديد = سطر هنا ويتراجع.
import type { StageKey } from '../../contracts/types';

/** أسباب الخسارة (CLAUDE.md §7) — سبب إجباري مع `lost`. */
export const LOST_REASON_KEYS = ['price', 'schedule', 'not_serious', 'competitor', 'no_response', 'unsupported_request', 'other'] as const;
export const LOST_REASON_LABELS: Record<(typeof LOST_REASON_KEYS)[number], string> = {
  price: 'السعر',
  schedule: 'المواعيد',
  not_serious: 'مش جاد',
  competitor: 'راح لمنافس',
  no_response: 'مش بيرد خالص',
  unsupported_request: 'طلب حاجة مش بنقدمها',
  other: 'أخرى',
};

/** أسباب «غير مؤهل» (CLAUDE.md §7) — قائمة منفصلة، إجبارية مع `disqualified`. */
export const DISQUALIFY_REASON_KEYS = ['out_of_market', 'ad_message_only', 'not_a_customer', 'abusive_spam'] as const;
export const DISQUALIFY_REASON_LABELS: Record<(typeof DISQUALIFY_REASON_KEYS)[number], string> = {
  out_of_market: 'خارج السوق',
  ad_message_only: 'رسالة الإعلان بس ومردش',
  not_a_customer: 'مش أسرة',
  abusive_spam: 'رسالة مسيئة/سبام',
};

/** المرحلة لما الكارت ملوش ولا انتقال لسه (كل كارت بيبدأ هنا — migration 0007). */
export const INITIAL_STAGE: StageKey = 'new_conversation';

/**
 * ترتيب الفانل البيعي للمراحل المفتوحة (CLAUDE.md §7 «أبعد نقطة وصلتلها الأسرة»). lost/disqualified مقفولين
 * ومش في الترتيب — أي مرحلة مفتوحة بتكسب عليهم في الدمج. (قرار تجاري مؤقت — مستني تأكيد المالك.)
 */
/** ترتيب عرض القمع (7 مراحل) — المصدر الوحيد لأي شاشة بتعرض القمع أو بتقترح نقل مرحلة. (قرار المالك 2026-12-04) */
export const FUNNEL_STAGES: readonly StageKey[] = [
  'new_conversation', 'qualified', 'trial_booked', 'trial_attended', 'offer_sent', 'subscribed_unpaid', 'paid',
];
export const FUNNEL_ORDER: readonly StageKey[] = [...FUNNEL_STAGES, 'active'];

/** الفاعل بتاع سطر «المرحلة الأبعد» في الدمج — مش انتقال حقيقي، فالفانل بيستبعده. */
export const MERGE_ACTOR = 'handler:pipeline.onFamilyMerged';

/** مراحل محتاجة سبب، والقائمة المسموحة لكل واحدة. */
export const REASONS_BY_STAGE: Partial<Record<StageKey, readonly string[]>> = {
  lost: LOST_REASON_KEYS,
  disqualified: DISQUALIFY_REASON_KEYS,
};

/**
 * القاعدة الذهبية (CLAUDE.md §1): التحويل النهائي هو الدفع. `subscribed_unpaid` **مش** منهم أبدًا.
 * أي استعلام تحويل في السيستم لازم ياخد القائمة دي (مش يكتب المراحل بإيده).
 */
export const FINAL_CONVERSION_STAGES = ['paid', 'active'] as const satisfies readonly StageKey[];

/**
 * مراحل مبتتحركش يدوي من الـ Kanban (قرار مراجعة PR #5: ممنوع حتى للإدارة — الدفع هو التحويل النهائي).
 * TODO(مهمة 9 billing): handler لأول `payment.recorded` للأسرة ← paid **من أي مرحلة** (حتى lost/disqualified،
 *   لأن الفلوس وصلت فعلًا). TODO(التجديد الأول): ← active بنفس الطريقة. الاتنين بالحدث بس.
 */
export const EVENT_ONLY_STAGES: readonly StageKey[] = ['paid', 'active'];
