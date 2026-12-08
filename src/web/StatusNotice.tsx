import './StatusNotice.css';

/** إجراء واحد جوه الشريط: نص الزرار + اللي بيعمله. */
export type StatusNoticeAction = { label: string; onClick: () => void };

/**
 * `StatusNotice` — شريط «خد بالك» جوه شاشة شغالة (قرار المالك ٨ ديسمبر ٢٠٢٦).
 *
 * مش خطأ: مفيش `cause` ولا `fixSteps`، ومفيش زرار إغلاق. الحالة اللي بتمنع الموظف تكمّل مكانها
 * `ErrorState`، والشاشة اللي واقفة كلها مكانها `StatePanel`، ومفيش صلاحية مكانها `UnavailablePage`.
 *
 * `tone`: `warning` لخطر بيانات (حاجة اتغيرت أو مش متسقة) · `info` لملاحظة سياق · `danger` لخطر مال
 * (حاجة اتكتبت غلط أو بعد القفل). التلاتة من tokens.
 *
 * **مفيش إخفاء أوتوماتيك ولا زرار إغلاق:** التحذير بيفضل طول ما الشرط موجود. تحذير بيختفي لوحده = الموظف
 * ما قراهوش. وده الفرق بينه وبين `NoticeLine` في `notice.tsx`: داك نتيجة إجراء لحظية، وده شرط بيانات ثابت.
 */
export type StatusNoticeProps =
  | { tone: 'info'; text: string; action?: StatusNoticeAction }
  | { tone: 'warning'; text: string; action?: StatusNoticeAction }
  | { tone: 'danger'; text: string; action?: StatusNoticeAction };

export function StatusNotice(props: StatusNoticeProps) {
  return (
    <div className="wahy-notice" data-tone={props.tone} role="status">
      <p className="wahy-notice-text">{props.text}</p>
      {props.action && <button type="button" className="link" onClick={props.action.onClick}>{props.action.label}</button>}
    </div>
  );
}
