import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { ReasonedButton } from '../disabled-reason';
import './actions.css';

/**
 * كمبوننت الزراير الموحّد (قرار أحمد 7 ديسمبر 2026 — «كمبوننت واحد»، زي ViewButton في أودو بس الأهلية من السيرفر).
 *
 * السيرفر هو اللي بيقرر لكل إجراء: `visible` (يظهر ولا لأ)، `allowed` (يتضغط ولا لأ)، و`reason` (ليه مقفول).
 * القاعدة اللي السيرفر بيمشي عليها:
 *  - الإجراء اللي مالوش معنى في الحالة دي خالص (دفعة على فاتورة مسددة، إرجاع ملغاة لمسودة) ← `visible=false`.
 *  - الإجراء اللي المستخدم متوقعه بس فيه عائق يتحل (فترة مقفولة، دفعة مربوطة) ← ظاهر مقفول وتحته سببه.
 * الشاشة مبتحسبش أهلية بنفسها: بتسلّم الرد للكمبوننت ده وبس.
 */
// قرار المالك 7 ديسمبر 2026 (دمج PR 86): الترحيل لـActionButton تدريجي — كل شاشة تتنقل لوحدها،
// والقايمة المجمّدة في src/web/__tests__/reasoned-button-guard.test.tsx هي اللي بتمنع أي شاشة جديدة
// تستورد ReasonedButton/reasonAttrs/DisabledReason على طول. ممنوع كومبوننت تالت للزراير: إما
// ActionButton أو ReasonedButton اللي تحته — مفيش نسخة تانية بتعمل نفس الحاجة.
export type ActionView = { visible: boolean; allowed: boolean; reason?: string };
export type ActionTone = 'primary' | 'secondary' | 'danger' | 'utility';
// احتياطي بس: السيرفر المفروض يبعت سبب كل إجراء مقفول. لو السبب ناقص، الرسالة بتقول مين يتكلم
// وإيه الخطوة — مش «مش متاح» من غير صاحب قرار (قاعدة رسائل الأزرار المقفولة، 7 ديسمبر 2026).
export const ACTION_UNAVAILABLE = 'الإجراء ده مش متاح لحسابك دلوقتي. كلّم المالك أو المحاسب المسؤول، ولو المفروض يكون متاح قول له اسم الإجراء اللي بتحاول تعمله.';
const TONE_ORDER: Record<ActionTone, number> = { primary: 0, secondary: 1, danger: 2, utility: 3 };

export type ActionButtonProps = {
  /** دور ARIA اختياري — بيتحط على الزرار نفسه لما الكومبوننت بيبقى بند جوه قائمة (`menuitem`). الافتراضي: مفيش دور. */
  role?: string;
  /** اختياري (قرار المالك ٨ ديسمبر ٢٠٢٦): إجراء محلي مش جاي من السيرفر = ظاهر ومسموح. */
  action?: ActionView | null;
  label: ReactNode;
  onClick: () => void;
  tone?: ActionTone;
  /** طلب شغّال: الزرار بيتقفل مؤقتًا من غير سطر سبب (مش عائق، ده انتظار). */
  busy?: boolean;
  /**
   * سطر السبب ظاهر ولا لأ. **القاعدة:** سبب مش واضح من السياق («الكتابة للمالك بس»، «فيه تحديث شغال») = سطر ظاهر.
   * سبب واضح من السياق («مفيش تعديلات لسه، مفيش حاجة تتحفظ») = `false`: السطر بيبقى ضوضاء.
   * **السبب عمره ما بيتشال** — بيختفي بصريًا ويفضل موصول بالزرار لقرّاء الشاشة.
   */
  reasonVisible?: boolean;
  /** داخلي: ActionBar بيرقّي أول إجراء متاح لأساسي لو مفيش أساسي ظاهر. */
  promoted?: boolean;
  className?: string;
  /** نص لقارئ الشاشة لما يكون نص الزرار الظاهر مش كفاية (مثال: «تحديث» لوحدها في شريط فيه أزرار كتير). */
  ariaLabel?: string;
  /**
   * مؤقت (قرار المالك ٨ ديسمبر ٢٠٢٦): `legacy` = الزرار يفضل **بشكل الشاشة الحالي بالحرف** —
   * الكومبوننت بيملك السلوك بس (التعطيل · السبب · الإخفاء)، والشكل لسه من كلاس الشاشة.
   * شرط الشيل: قرار توحيد شكل الزراير. ساعتها الفرع ده بيتشال وكل الزراير تاخد `.wahy-action`.
   * مقيس: PSNR = inf قبل/بعد في الأربع حالات (بدون كلاس · primary-action · link · billing-secondary).
   */
  shape?: 'legacy';
  /** tooltip الزرار لما يكون موجود عند الشاشة أصلًا (بيتمرّر زي ما هو، ومش بيتولّد من الكومبوننت). */
  title?: string;
  /** الزرار بيعلن إنه **مختار** في مجموعة (تاب/فلتر) — `aria-pressed`، ومش بياخد شكل الزرار الأساسي. */
  ariaPressed?: boolean;
};

/** إجراء محلي مش جاي من السيرفر (طباعة، إغلاق): ظاهر ومسموح دايمًا. */
export const LOCAL_ACTION: ActionView = { visible: true, allowed: true };

export function ActionButton({ action = LOCAL_ACTION, label, onClick, tone = 'secondary', busy = false, promoted = false, className, ariaLabel, reasonVisible = true, shape, title, ariaPressed, role }: ActionButtonProps) {
  if (!action?.visible) return null;
  const shown: ActionTone = promoted ? 'primary' : tone;
  // `legacy` = شكل الشاشة الحالي (مفيش كلاسات .wahy-action*): الكومبوننت بيملك السلوك والشكل لسه للشاشة.
  const legacy = shape === 'legacy';
  // في `legacy` مفيش سبب مخترع: الزرار بيفضل مقفول زي ما كان، من غير tooltip أو سطر جديد.
  const reason = action.allowed ? null : action.reason ?? (legacy ? null : ACTION_UNAVAILABLE);
  return <ReasonedButton type="button" role={role} data-tone={shown} data-shape={legacy ? 'legacy' : undefined} title={title} aria-pressed={ariaPressed}
    className={(legacy ? 'wahy-action-legacy' : 'wahy-action wahy-action-' + shown) + (className ? ' ' + className : '')}
    disabled={!action.allowed || busy} aria-busy={busy || undefined} aria-label={ariaLabel} reason={reason} reasonLine={reasonVisible} onClick={onClick}>{label}</ReasonedButton>;
}


type ActionChild = ReactElement<ActionButtonProps>;
const isAction = (c: ReactNode): c is ActionChild => isValidElement(c) && c.type === ActionButton;

/**
 * شريط الإجراءات: ترتيب ثابت في كل السيستم — الأساسي، بعده الثانوي، بعده الخطر، وفي الآخر الأدوات (طباعة/إغلاق).
 * لو مفيش أساسي ظاهر ومسموح، أول ثانوي مسموح بياخد شكل الأساسي (زي أودو: زرار واحد ملوّن على الأكتر).
 */
export function ActionBar({ children }: { children?: ReactNode }) {
  const items = Children.toArray(children).filter(isAction).filter(c => c.props.action?.visible);
  const sorted = items.map((c, i) => ({ c, i })).sort((a, b) => (TONE_ORDER[a.c.props.tone ?? 'secondary'] - TONE_ORDER[b.c.props.tone ?? 'secondary']) || a.i - b.i).map(x => x.c);
  const hasPrimary = sorted.some(c => c.props.tone === 'primary' && c.props.action?.allowed);
  const promoteKey = hasPrimary ? null : sorted.find(c => (c.props.tone ?? 'secondary') === 'secondary' && c.props.action?.allowed)?.key ?? null;
  return <>{sorted.map(c => {
    const demote = c.props.tone === 'primary' && !c.props.action?.allowed;
    return <ActionButton {...c.props} key={c.key} tone={demote ? 'secondary' : c.props.tone} promoted={c.key === promoteKey} />;
  })}</>;
}
