import './StatePanel.css';

/** إجراء واحد جوه حالة الفراغ: نص الزرار + اللي بيعمله. */
export type StateAction = { label: string; onClick: () => void };

/**
 * `StatePanel` — الكومبوننت الوحيد اللي بيرسم حالة غير المحتوى (مواصفة المالك ٨ ديسمبر ٢٠٢٦):
 * `empty` (مفيش حاجة لسه + اللي المفروض يحصل) · `error` (حصل إيه + خطوات الإصلاح) ·
 * `loading` (هيكل عظمي مش سبينر) · `unavailable` (مفيش صلاحية + مين يقدر يدّيها).
 *
 * التوقيع بيمنع الغلط بالكومبايلر مش بالمراجعة: حالة الخطأ **لازم** يكون معاها `cause` و`fixSteps`
 * (عنصر واحد على الأقل)، فمستحيل تتكتب رسالة خطأ من غير سبب وخطوة إصلاح.
 */
export type StatePanelProps =
  | { state: 'empty'; title: string; description: string; action?: StateAction }
  | { state: 'error'; title: string; cause: string; fixSteps: [string, ...string[]] }
  | { state: 'loading'; title: string }
  | { state: 'unavailable'; title: string; description: string; whoCanGrant: string };

export function StatePanel(props: StatePanelProps) {
  if (props.state === 'error')
    return (
      <section className="wahy-state" data-state="error" role="alert">
        <p className="wahy-state-title">{props.title}</p>
        <p className="wahy-state-cause">{props.cause}</p>
        <ol className="wahy-state-steps">
          {props.fixSteps.map((step, i) => <li key={i}>{step}</li>)}
        </ol>
      </section>
    );
  if (props.state === 'loading')
    return (
      <section className="wahy-state" data-state="loading" role="status" aria-busy="true">
        <p className="wahy-state-title">{props.title}</p>
        <div className="wahy-state-skeleton" aria-hidden="true"><span /><span /><span /></div>
      </section>
    );
  if (props.state === 'unavailable')
    return (
      <section className="wahy-state" data-state="unavailable" role="status">
        <p className="wahy-state-title">{props.title}</p>
        <p className="wahy-state-description">{props.description}</p>
        <p className="wahy-state-grant">{props.whoCanGrant}</p>
      </section>
    );
  return (
    <section className="wahy-state" data-state="empty" role="status">
      <p className="wahy-state-title">{props.title}</p>
      <p className="wahy-state-description">{props.description}</p>
      {props.action && <button type="button" className="primary-action" onClick={props.action.onClick}>{props.action.label}</button>}
    </section>
  );
}
