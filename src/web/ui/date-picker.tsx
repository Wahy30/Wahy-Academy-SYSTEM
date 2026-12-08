import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { WEEKDAYS } from '../labels';
import { ARABIC_MONTHS } from '../../shared/months';
import './date-picker.css';

/** تقويم عربي RTL للكمبوننت المشترك (`DateField` في components.tsx).
 *  رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م (تلات سكرين شوت من #/issueInvoice على الستيدج): العرض mm/dd/yyyy،
 *  والتقويم نفسه إنجليزي (December / Su Mo Tu We Th Fr Sa / Clear / Today). السبب إن الحقل كان بيرندر
 *  تقويم المتصفح الأصلي، واللي بيترسم بلغة الجهاز ومفيش واجهة تضبطه. الحقل بقى PICKER: بيتقري كزر
 *  ويفتح التقويم ده — مفيش كتابة يدوية. اللي بيخرج ISO زي ما كان، فـ٥٣ مكان استخدام ما اتغيّرش.
 *  «النهاردة» بتوقيت القاهرة (cairoToday) مش توقيت الجهاز. */

const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const splitIso = (v: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v); return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null; };
const monthDays = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const weekdayOf = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
const shiftMonth = (y: number, m: number, delta: number) => { const t = y * 12 + (m - 1) + delta; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; };
const shiftDay = (v: string, delta: number) => { const p = splitIso(v)!; const t = new Date(Date.UTC(p.y, p.m - 1, p.d + delta)); return isoDay(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };
const clampDay = (y: number, m: number, d: number) => isoDay(y, m, Math.min(d, monthDays(y, m)));

export function DateCalendar({ value, min, max, today, label, onPick, onClose, style }: {
  /** اليوم المختار ISO (فاضي لو مفيش قيمة). */
  value: string;
  min?: string;
  max?: string;
  today: string;
  label: string;
  /** يوم مختار، أو '' لمسح القيمة. */
  onPick: (isoDate: string) => void;
  /** الإغلاق — refocus بيرجّع الفوكس لزر الحقل. */
  style?: CSSProperties; onClose: (refocus: boolean) => void;
}) {
  const start = splitIso(value) ?? splitIso(today)!;
  const [view, setView] = useState({ y: start.y, m: start.m });
  const [cursor, setCursor] = useState(value || today);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const inRange = (day: string) => (!min || day >= min) && (!max || day <= max);
  // الفوكس بيروح لليوم اللي عليه المؤشر — والاتجاه RTL: يمين بيرجّع يوم، شمال بيقدّم يوم.
  useEffect(() => {
    const el = gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${cursor}"]`);
    el?.focus({ preventScroll: true });
  }, [cursor, view.y, view.m]);
  const move = (next: string) => { const p = splitIso(next); if (!p) return; setCursor(next); if (p.y !== view.y || p.m !== view.m) setView({ y: p.y, m: p.m }); };
  const goMonth = (delta: number) => { const next = shiftMonth(view.y, view.m, delta); const p = splitIso(cursor)!; setView(next); setCursor(clampDay(next.y, next.m, p.d)); };
  const onKey = (event: React.KeyboardEvent) => {
    const p = splitIso(cursor)!;
    switch (event.key) {
      case 'Escape': event.preventDefault(); onClose(true); return;
      case 'Enter': case ' ': event.preventDefault(); if (inRange(cursor)) onPick(cursor); return;
      case 'ArrowRight': event.preventDefault(); move(shiftDay(cursor, -1)); return;
      case 'ArrowLeft': event.preventDefault(); move(shiftDay(cursor, 1)); return;
      case 'ArrowUp': event.preventDefault(); move(shiftDay(cursor, -7)); return;
      case 'ArrowDown': event.preventDefault(); move(shiftDay(cursor, 7)); return;
      case 'Home': event.preventDefault(); move(shiftDay(cursor, -weekdayOf(p.y, p.m, p.d))); return;
      case 'End': event.preventDefault(); move(shiftDay(cursor, 6 - weekdayOf(p.y, p.m, p.d))); return;
      case 'PageUp': event.preventDefault(); goMonth(-1); return;
      case 'PageDown': event.preventDefault(); goMonth(1); return;
      default: return;
    }
  };
  const lead = weekdayOf(view.y, view.m, 1);
  const total = monthDays(view.y, view.m);
  const cells: (string | null)[] = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= total; d++) cells.push(isoDay(view.y, view.m, d));
  while (cells.length % 7) cells.push(null);
  const rows: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  const selected = (value || '').slice(0, 10);
  return <div className="date-cal" role="dialog" aria-label={'تقويم ' + label} style={style}>
    <div className="date-cal-head">
      <button type="button" className="date-cal-nav" aria-label="الشهر السابق" onClick={() => goMonth(-1)}>‹</button>
      <span className="date-cal-title" aria-live="polite">{ARABIC_MONTHS[view.m - 1]} {view.y}</span>
      <button type="button" className="date-cal-nav" aria-label="الشهر التالي" onClick={() => goMonth(1)}>›</button>
    </div>
    <div className="date-cal-week" aria-hidden="true">{WEEKDAYS.map((day) => <span key={day}>{day}</span>)}</div>
    <div className="date-cal-grid" role="grid" ref={gridRef} onKeyDown={onKey} data-cal-month={isoDay(view.y, view.m, 1).slice(0, 7)}>
      {rows.map((row, ri) => <div className="date-cal-row" role="row" key={ri}>
        {row.map((day, ci) => day === null
          ? <span className="date-cal-blank" role="gridcell" aria-hidden="true" key={ci} />
          : <button type="button" role="gridcell" key={ci} data-day={day} tabIndex={day === cursor ? 0 : -1} className="date-cal-day"
            aria-label={`${WEEKDAYS[weekdayOf(view.y, view.m, Number(day.slice(8)))]} ${Number(day.slice(8))} ${ARABIC_MONTHS[view.m - 1]} ${view.y}`}
            aria-selected={day === selected} aria-current={day === today ? 'date' : undefined}
            disabled={!inRange(day)} onClick={() => onPick(day)}>{Number(day.slice(8))}</button>)}
      </div>)}
    </div>
    <div className="date-cal-actions">
      <button type="button" onClick={() => onPick(today)}>اليوم</button>
      <button type="button" onClick={() => onPick('')}>مسح</button>
      <button type="button" onClick={() => onClose(true)}>إغلاق</button>
    </div>
  </div>;
}
