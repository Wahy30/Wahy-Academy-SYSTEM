import { ActionButton, LOCAL_ACTION, type ActionView } from './ActionButton';

/**
 * زرار التحديث الموحّد (٨ ديسمبر ٢٠٢٦): كان ٢٨ زرار على ٢٢ شاشة بـ١٣ نص و٤ كلاسات و٤ مواضع.
 * الفعل واحد («تحديث»)، واللي بيتغيّر هو الهدف — فالشاشة بتسلّم الهدف بس، والفعل ملك الكومبوننت.
 * `target` إلزامي على أي شاشة فيها أكتر من هدف (Conversations: القايمة والمحادثة مع بعض على نفس الشاشة)،
 * ومسموح يفضل فاضي لما يكون فيه هدف واحد — عشان الزرار ما يبقاش بيكدب ويقول نفس النص لحاجتين.
 * بيلف ActionButton (قرار المالك ٨ ديسمبر): مفيش `<button>` جديد، فالأهلية والسبب وaria-busy من مكان واحد.
 */
export type RefreshButtonProps = {
  onClick: () => void;
  /** اسم الهدف اللي بيتحدّث، بيتحط بعد «تحديث». سيبه فاضي لو الشاشة فيها هدف واحد. */
  target?: string;
  busy?: boolean;
  /** سبب التعطيل. لو موجود الزرار بيتقفل والسبب بيتعرض تحته (ReasonedButton). */
  reason?: string;
  /** شكل الزرار: utility (نص، الافتراضي) أو secondary (شاشات الفواتير اللي كل زرايرها كده). */
  variant?: 'utility' | 'secondary';
  ariaLabel?: string;
};

export function RefreshButton({ onClick, target, busy = false, reason, variant = 'utility', ariaLabel }: RefreshButtonProps) {
  const label = target ? 'تحديث ' + target : 'تحديث';
  const action: ActionView = reason ? { visible: true, allowed: false, reason } : LOCAL_ACTION;
  return <ActionButton action={action} label={label} onClick={onClick} busy={busy} ariaLabel={ariaLabel}
    tone={variant === 'secondary' ? 'secondary' : 'utility'} />;
}
