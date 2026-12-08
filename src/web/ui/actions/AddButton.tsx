import { ActionButton, LOCAL_ACTION, type ActionView } from './ActionButton';

/**
 * زرار الإضافة الرئيسي الموحّد (٨ ديسمبر ٢٠٢٦): كان ٣ صيغ (`<button primary-action>` خام، `ActionButton primary`،
 * وأزرار جوه PageHeader) و٦ نصوص («إضافة أسرة» · «مهمة جديدة» · «إنشاء فاتورة» · «جديد» · «+ إضافة استحقاق» · «إنشاء اشتراك»).
 * الفعل واحد («إضافة»)، واللي بيتغيّر هو المسمّى — فالشاشة بتسلّم `noun` بس، والفعل ملك الكومبوننت.
 * مكانه الوحيد: خانة التولبار (`useToolbar` → `actions`/`create`). مفيش شكل تاني: tone=primary ثابت.
 * بيلف ActionButton (مفيش `<button>` جديد): الأهلية والسبب وaria-busy من مكان واحد.
 */
export type AddButtonProps = {
  /** المسمّى بعد «إضافة»: «أسرة»، «مهمة»، «فاتورة». */
  noun: string;
  onClick: () => void;
  busy?: boolean;
  /** سبب التعطيل. لو موجود الزرار بيتقفل والسبب بيتعرض تحته. */
  reason?: string;
};

export function AddButton({ noun, onClick, busy = false, reason }: AddButtonProps) {
  const action: ActionView = reason ? { visible: true, allowed: false, reason } : LOCAL_ACTION;
  return <ActionButton action={action} tone="primary" label={'إضافة ' + noun} onClick={onClick} busy={busy} />;
}
