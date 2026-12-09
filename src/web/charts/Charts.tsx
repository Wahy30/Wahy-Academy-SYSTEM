// Small SVG/CSS chart parts for the owner screens. Every chart gets its numbers from the same response as its table ("عرض البيانات").
import './charts.css';
// Missing values are shown as «غير متاح», never as zero. Charts keep left-to-right chronology and numerals inside an RTL page.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LinkButton } from '../ui';

export function ChartFrame({ id, table, label, columns, rows, children }: {
  id: string;
  /** جدول جاهز (توافق قديم). الأفضل `columns` + `rows` عشان الجدول يتولّد هنا. */
  table?: ReactNode;
  /** اسم الجدول الميسور (`aria-label`) — بيتحط على `<table>` اللي بيتولّد هنا. */
  label?: string;
  columns?: readonly ReactNode[];
  rows?: readonly (readonly ReactNode[])[];
  children: ReactNode;
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  return <div className="chart-frame" data-chart-frame={id} data-chart-view={view}>
    <div className="chart-frame-head"><LinkButton type="button" data={{ 'data-chart-toggle': true }} aria-pressed={view === 'table'} onClick={() => setView(view === 'chart' ? 'table' : 'chart')}>{view === 'chart' ? 'عرض البيانات' : 'عرض الرسم'}</LinkButton></div>
    {view === 'chart' ? children : <div className="screen-table-scroll">{
      // جدول البيانات الميسور: بيتولّد هنا بدل ما كل شاشة تكتب `<table>` بإيدها.
      table ?? (columns && rows
        ? <table aria-label={label}><thead><tr>{columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
            <tbody>{rows.map((r, ri) => <tr key={ri}>{r.map((c, ci) => <td key={ci}>{c}</td>)}</tr>)}</tbody></table>
        : null)
    }</div>}
  </div>;
}

export type Point = { label: string; value: number | null };
const W = 600, H = 220, PT = 20, PB = 34, PR = 30;
export function LineChart({ points, ariaLabel, format }: { points: readonly Point[]; ariaLabel: string; format: (v: number) => string }) {
  const nums = points.flatMap(p => p.value === null ? [] : [p.value]);
  const box = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const count = points.length;
  useEffect(() => { const el = box.current; if (!el) return; const over = el.scrollWidth > el.clientWidth + 1; setScrolls(over); if (over) el.scrollLeft = el.scrollWidth; }, [count, nums.length]);
  if (nums.length === 0) return <p className="chart-unavailable" role="status">مش متاح</p>;
  const longest = Math.max(...nums.map(v => format(v).length), format(Math.max(1, ...nums)).length, 1), PX = Math.max(44, Math.ceil(longest * 7.5) + 14);
  const max = Math.max(1, ...nums), min = Math.min(0, ...nums), n = points.length, span = max - min;
  const x = (i: number) => n === 1 ? W / 2 : PX + (i * (W - PX - PR)) / (n - 1), y = (v: number) => PT + (1 - (v - min) / span) * (H - PT - PB), zeroY = y(0);
  const segments: string[] = []; let cur: string[] = [];
  points.forEach((p, i) => { if (p.value === null) { if (cur.length) segments.push(cur.join(' ')); cur = []; } else cur.push(`${x(i).toFixed(1)},${y(p.value).toFixed(1)}`); });
  if (cur.length) segments.push(cur.join(' '));
  const lastIdx = (() => { for (let i = n - 1; i >= 0; i--) if (points[i]!.value !== null) return i; return -1; })();
  const tickW = (i: number) => points[i]!.label.length * 7 + 8;
  const tickIdx: number[] = [];
  for (let i = n - 1; i >= 0; i--) { const j = tickIdx[tickIdx.length - 1]; if (j === undefined || x(j) - x(i) >= (tickW(i) + tickW(j)) / 2 + 6) tickIdx.push(i); }
  tickIdx.reverse();
  return <div className="chart-line-wrap"><div className="chart-line" dir="ltr" ref={box}>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} preserveAspectRatio="xMidYMid meet">
      <line className="chart-axis" x1={PX} y1={zeroY} x2={W - PR + 8} y2={zeroY} /><line className="chart-axis" x1={PX} y1={PT} x2={PX} y2={H - PB} />
      <text className="chart-tick" x={PX - 6} y={PT + 4} textAnchor="end">{format(max)}</text><text className="chart-tick" x={PX - 6} y={H - PB + 4} textAnchor="end">{min < 0 ? format(min) : 0}</text>{min < 0 && <text className="chart-tick" x={PX - 6} y={zeroY + 4} textAnchor="end">0</text>}
      {segments.map((s, i) => <polyline key={i} className="chart-path" points={s} fill="none" />)}
      {points.map((p, i) => p.value === null ? null : <circle key={i} className="chart-dot" cx={x(i)} cy={y(p.value)} r={4} tabIndex={0} aria-label={`${p.label}: ${format(p.value)}`}><title>{`${p.label}: ${format(p.value)}`}</title></circle>)}
      {lastIdx >= 0 && (() => { const ly = y(points[lastIdx]!.value!), below = ly - 9 < PT - 4; return <text className="chart-value" x={Math.min(Math.max(x(lastIdx), PX + format(points[lastIdx]!.value!).length * 7), W - PR + 8)} y={below ? ly + 20 : ly - 9} textAnchor="end">{format(points[lastIdx]!.value!)}</text>; })()}
      {tickIdx.map(i => <text key={i} className="chart-tick" x={x(i)} y={H - 12} textAnchor={i === n - 1 && n > 1 ? 'end' : i === 0 && n > 1 ? 'start' : 'middle'}>{points[i]!.label}</text>)}
    </svg>
  </div>{scrolls && <p className="chart-scroll-hint" role="note">اسحب يمين وشمال لعرض باقي الشهور ↔</p>}</div>;
}

export function ProgressBar({ value, max, label, text }: { value: number; max: number; label: string; text: string }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : 0;
  return <div className="chart-progress">
    <div className="chart-progress-head"><span>{label}</span><bdi dir="ltr">{text}</bdi></div>
    <div className="chart-progress-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-valuetext={text}><span style={{ width: pct + '%' }} /></div>
  </div>;
}

export function CompareBars({ items, ariaLabel }: { items: readonly { label: string; value: number; text: string }[]; ariaLabel: string }) {
  const max = Math.max(1, ...items.map(i => Math.abs(i.value)));
  return <div className="chart-compare" role="img" aria-label={ariaLabel}>{items.map(i => <div className="chart-compare-row" key={i.label}>
    <div className="chart-progress-head"><span>{i.label}</span><bdi dir="ltr">{i.text}</bdi></div>
    <div className="chart-progress-track"><span style={{ width: Math.max(2, Math.round((Math.abs(i.value) / max) * 100)) + '%' }} /></div></div>)}</div>;
}
