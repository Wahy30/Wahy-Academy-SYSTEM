import { ActionButton } from '../ui/actions/ActionButton';
import { Children, useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ReasonLinesContext, type ReasonLine } from '../reason-lines';
import './statusbar.css';

import type { FormStatusStep } from './form-status-types';
import type { BadgeTone } from '../ui/status/tones';
export type { FormStatusStep };
export type FormStatusbarProps<K extends string> = { states: readonly FormStatusStep<K>[]; activeKey: K; statusLabel: string; actionsLabel: string; children?: ReactNode;
  /** درجة الحالة الحالية (باتش ب، قرار ٨ ديسمبر ٢٠٢٦): الحالة النشطة في هيدر السجل هي المكان الوحيد اللي بيلبس الصلب. */
  tone?: BadgeTone;
  /** حالة مش مرحلة (زي تسوية الفاتورة): شارة جنب الأسهم، مش سهم زيادة. */
  badge?: ReactNode;
  /** رندر الحبات بشكل مختلف (زي شريط أودو السهمي) — الافتراضي هو الحبات الحالية، فمفيش تغيير لبقية الشاشات. */
  renderStates?: () => ReactNode };

/**
 * قاعدة أحمد 7 ديسمبر 2026 (8:39 م) — قاعدة واحدة لكل الشاشات:
 *   **شريط الحالة هو المكان الوحيد لحالة المستند. العنوان هوية. الشريط المايل حالة التسوية.**
 * يعني: ممنوع بادج/صف شارات تاني بيعيد حالة المستند جوه الصفحة، وممنوع عنوان الصفحة يكون حالة
 * (العنوان = رقم السجل أو تصنيف + جهة). حالة التسوية مكانها الشريط المايل (`web/ribbon/StateRibbon`)،
 * مش شريط الحالة. اللي بيخالف القاعدة دي بيتصلّح في الشاشة اللي بتخالفها، مش بتعديل هنا.
 */
/**
 * قاعدة أحمد 7 ديسمبر 2026 (بعد مراجعة الشكل): **الشريط صف أزرار بارتفاع واحد، وممنوع جواه أي نص متغير الطول.**
 * النص مكانه منطقة نص، والشريط مكانه أزرار. عشان كده أسباب الأزرار المقفولة بتتجمع تحت الشريط في منطقة لوحدها:
 * عمود واحد بمحاذاة واحدة، سطر لكل زرار بيبدأ باسم الزرار.
 * الطي **مقصود** (قرار 7 ديسمبر 2026): سببين أو أقل بيظهروا على طول من غير طي (مثال 00241: سطرين وخلاص)،
 * وأكتر من سببين بيتجمعوا تحت سطر بيفتح ويقفل — ولما يفتح بيتكتب «إخفاء» عشان المستخدم يعرف إنه يقدر يقفل تاني.
 * المنطق (aria-describedby لكل زرار على سطره) في ReasonedButton، ومش بيتغير.
 */
export function FormStatusbar<K extends string>({ states, activeKey, statusLabel, actionsLabel, children, badge, tone, renderStates }: FormStatusbarProps<K>) {
  const [open, setOpen] = useState(false), actionsId = useId(), toggle = useRef<HTMLButtonElement>(null);
  const hasActions = Children.toArray(children).length > 0, expanded = open && hasActions;
  // سطور أسباب الأزرار: الأزرار بتسجّلها بترتيب الرندر، والمنطقة دي هي اللي بترسمها (مش الشريط).
  const [lines, setLines] = useState<ReasonLine[]>([]);
  // حالة الطي: النص بيفتح ويقفل، واللي مكتوب على السطر بيتبع الحالة («ليه الأزرار دي مقفولة؟» / «إخفاء»).
  const [more, setMore] = useState(false);
  const register = useCallback((line: ReasonLine | null, id: string) => {
    setLines(previous => {
      const rest = previous.filter(item => item.id !== id);
      return line ? [...rest, line] : rest;
    });
  }, []);
  useEffect(() => { if (!hasActions) setOpen(false); }, [hasActions]);
  // رجعنا لسببين أو أقل: الطي بيتشال، فالحالة بترجع مقفولة عشان ما تفضلش عالقة على «إخفاء» بلا طي.
  useEffect(() => { if (lines.length <= 2) setMore(false); }, [lines.length]);
  useEffect(() => {
    if (!expanded) return;
    const doc = toggle.current?.ownerDocument; if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Escape جوه حوار فتحه إجراء (معاينة، تأكيد) بيقفل الحوار بس: لو قفلنا القايمة كمان الزرار اللي فتح الحوار بيستخبى والتركيز بيضيع للقايمة الجانبية (G-02، عرض 390).
      const inActions = !!doc.getElementById(actionsId)?.contains(doc.activeElement), onToggle = doc.activeElement === toggle.current;
      if (!inActions && !onToggle && doc.activeElement?.closest('dialog[open]')) return;
      setOpen(false);
      if (toggle.current?.getClientRects().length && inActions) toggle.current.focus();
    };
    doc.addEventListener('keydown', onKey);
    return () => doc.removeEventListener('keydown', onKey);
  }, [expanded, actionsId]);
  const line = (item: ReasonLine) => <p key={item.id} id={item.id} role="status" className="disabled-reason"><b>{item.label}</b> — {item.reason}</p>;
  return <div className="wahy-form-statusbar" data-actions={expanded ? 'open' : 'closed'}>
    {renderStates
      ? renderStates()
      : <ol className="wahy-form-states" aria-label={statusLabel}>
        {states.map(s => <li key={s.key} className={'wahy-form-state' + (s.key === activeKey ? ' active' : '')} data-tone={s.key === activeKey ? tone : undefined} aria-current={s.key === activeKey ? 'step' : undefined}>{s.label}</li>)}
      </ol>}
    {badge ? <span className="wahy-form-status-badge" role="status">{badge}</span> : null}
    {hasActions && <>
      <ActionButton shape="legacy" reasonVisible={false} buttonRef={toggle} className="wahy-form-actions-toggle" aria-expanded={expanded} aria-controls={actionsId} onClick={() => setOpen(v => !v)} label={<>{expanded ? 'إخفاء الإجراءات' : 'إجراءات'}</>} />
      <div className="wahy-form-state-actions" id={actionsId} role="group" aria-label={actionsLabel}>
        <ReasonLinesContext.Provider value={register}>{children}</ReasonLinesContext.Provider>
      </div>
    </>}
    {lines.length > 0 && <div className="wahy-form-statusbar-reasons" role="group" aria-label="أسباب الأزرار المقفولة">
      {lines.length > 2
        ? <details className="wahy-form-statusbar-reasons-more" open={more} onToggle={(e) => setMore(e.currentTarget.open)}><summary>{more ? 'إخفاء' : 'ليه الأزرار دي مقفولة؟'}</summary>{lines.map(line)}</details>
        : lines.map(line)}
    </div>}
  </div>;
}
