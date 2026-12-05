// تقرير التقدم الشهري: المدرس بيكتب لطلابه بس، والمتابعة بتراجع وتبعت لولي الأمر (المدرس ميقدرش يبعت).
import { useState, useEffect, type FormEvent } from 'react';
import { api, type Me } from '../../../web/api';
import { can } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { DataTable, EmptyState, ErrorState, FilterBar, LoadingState, NameText, PageHeader, StatusBadge } from '../../../web/components';
import { DisabledReason, reasonAttrs } from '../../../web/disabled-reason';
import { SearchInput, useDebouncedValue } from '../../../web/search';
import { formatInstant } from '../../../web/format';
import { useAct, items } from '../../conversations/ui/shared';

interface Pending { month: string; items: { subscription_id: string; child_name: string | null; teacher_name: string }[] }
interface Report { id: string; subscription_id: string; family_id: string; family_name: string | null; child_name: string | null; teacher_name: string; month: string; memorized_from: string | null; memorized_to: string | null; rating: number; surah_completed: number; teacher_notes: string | null; status: 'submitted' | 'reviewed' | 'sent'; submitted_at: string; sent_to_parent_at: string | null; updated_at: string }
const STATUS: Record<Report['status'], string> = { submitted: 'اتكتب', reviewed: 'اتراجع', sent: 'اتبعت للأهل' };
const STATUS_OPTIONS = [{ value: '', label: 'كل الحالات' }, { value: 'submitted', label: STATUS.submitted }, { value: 'reviewed', label: STATUS.reviewed }, { value: 'sent', label: STATUS.sent }];
/** آخر 12 شهر كخيارات فلتر الشهر (YYYY-MM) — الشهر الحالي أول واحد. */
function monthOptions(now: Date): { value: string; label: string }[] {
  const out = [{ value: '', label: 'كل الشهور' }];
  for (let i = 0; i < 12; i++) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)); out.push({ value: d.toISOString().slice(0, 7), label: d.toISOString().slice(0, 7) }); }
  return out;
}

export function ProgressReports({ me }: { me: Me }) {
  const pending = useResource<Pending>('progress-pending', s => api('GET', '/progress-reports/pending', undefined, s));
  const [nameInput, setNameInput] = useState(''), [statusFilter, setStatusFilter] = useState(''), [monthFilter, setMonthFilter] = useState(''), [cursors, setCursors] = useState<string[]>([]);
  const search = useDebouncedValue(nameInput.trim()), cursor = cursors.at(-1);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  useEffect(() => { setCursors([]); }, [search, statusFilter, monthFilter]);
  const list = useResource<{ items: Report[]; next_cursor: string | null }>('progress-list:' + JSON.stringify([search, statusFilter, monthFilter, cursor ?? null]), s => {
    const qs = new URLSearchParams();
    if (search) qs.set('q', search);
    if (statusFilter) qs.set('status', statusFilter);
    if (monthFilter) qs.set('month', monthFilter);
    if (cursor) qs.set('cursor', cursor);
    const q = qs.toString();
    return api('GET', '/progress-reports' + (q ? '?' + q : ''), undefined, s);
  });
  const reloadAll = () => { pending.reload(); list.reload(); };
  const { act, busy, Feedback } = useAct(reloadAll);
  const writer = can(me, 'progressReports.write'), reviewer = can(me, 'progressReports.review');
  const [editing, setEditing] = useState<{ subscription_id: string; name: string | null; report?: Report } | null>(null);
  const listPage = list.resource.status === 'ready' ? list.resource.data : null;
  return <section dir="rtl">
    <PageHeader title="تقارير التقدم الشهرية"><p className="hint">{reviewer ? 'راجع تقارير المدرسين وابعتها لولي الأمر. الإرسال بيحترم قواعد التواصل المسموح بيها (موافقة ولي الأمر والتوقيت).' : 'اكتب تقرير الشهر لكل طالب. المتابعة هي اللي بتراجعه وتبعته للأهل.'}</p></PageHeader>
    {writer && <section className="card"><h3>محتاجين تقرير الشهر ده {pending.resource.status === 'ready' && `(${pending.resource.data.month})`}</h3>
      {pending.resource.status === 'loading' && <LoadingState />}{pending.resource.status === 'error' && <ErrorState message={pending.resource.message} retry={pending.reload} />}
      {pending.resource.status === 'ready' && (items(pending.resource.data).length === 0 ? <EmptyState message="كل الطلاب ليهم تقرير الشهر ده." /> :
        <ul className="convo-list">{items(pending.resource.data).map(p => <li key={p.subscription_id}><NameText>{p.child_name}</NameText> · {p.teacher_name}
          <button type="button" className="link" disabled={busy} onClick={() => setEditing({ subscription_id: p.subscription_id, name: p.child_name })}>اكتب التقرير</button></li>)}</ul>)}
    </section>}
    {editing && <ReportForm key={editing.subscription_id + (editing.report?.id ?? '')} target={editing} month={pending.resource.status === 'ready' ? pending.resource.data.month : ''} busy={busy}
      onSave={async body => { if (await act('POST', '/progress-reports', body, 'اتحفظ التقرير.')) setEditing(null); }} onCancel={() => setEditing(null)} />}
    <section className="card"><h3>التقارير</h3>
      <FilterBar><SearchInput label="بحث باسم الطالب أو الأسرة أو المدرس" value={nameInput} onChange={setNameInput} placeholder="اكتب اسم الطالب أو الأسرة أو المدرس" />
        <label>الحالة<select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>{STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
        <label>الشهر<select value={monthFilter} onChange={e => setMonthFilter(e.target.value)}>{monthOptions(new Date()).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
        <button type="button" className="link" onClick={list.reload}>تحديث</button></FilterBar>
      {list.resource.status === 'loading' && <LoadingState />}{list.resource.status === 'error' && <ErrorState message={list.resource.message} retry={list.reload} />}
      {list.resource.status === 'ready' && (items(list.resource.data).length === 0 ? <EmptyState message={search || statusFilter || monthFilter ? 'مفيش تقارير مطابقة للفلتر.' : 'مفيش تقارير لسه.'} /> :
        <DataTable label="تقارير التقدم" mobileCards><thead><tr><th>الطالب</th><th>الأسرة</th><th>الشهر</th><th>الحفظ</th><th>التقييم</th><th>الحالة</th><th></th></tr></thead>
          <tbody>{items(list.resource.data).map(r => <tr key={r.id}>
            <td data-label="الطالب"><NameText>{r.child_name}</NameText><div className="hint"><NameText>{r.teacher_name}</NameText></div></td>
            <td data-label="الأسرة"><NameText>{r.family_name ?? 'أسرة بدون اسم'}</NameText></td>
            <td data-label="الشهر">{r.month}</td>
            <td data-label="الحفظ">{[r.memorized_from, r.memorized_to].filter(Boolean).join(' ← ') || 'غير محدد'}{r.surah_completed ? ' · ختم سورة' : ''}</td>
            <td data-label="التقييم">{r.rating} / 5</td>
            <td data-label="الحالة"><StatusBadge>{STATUS[r.status]}</StatusBadge>{r.sent_to_parent_at && <div className="hint">{formatInstant(r.sent_to_parent_at)}</div>}</td>
            <td><div className="screen-actions">
              {writer && r.status !== 'sent' && <button type="button" className="link" disabled={busy} onClick={() => setEditing({ subscription_id: r.subscription_id, name: r.child_name, report: r })}>تعديل</button>}
              {reviewer && r.status === 'submitted' && <button type="button" className="link" disabled={busy} onClick={() => void act('POST', '/progress-reports/' + encodeURIComponent(r.id) + '/review', { expected_updated_at: r.updated_at }, 'اتراجع.')}>مراجعة</button>}
              {reviewer && r.status !== 'sent' && <button type="button" className="link" disabled={busy} onClick={() => { if (window.confirm('إرسال التقرير لولي الأمر؟')) void act('POST', '/progress-reports/' + encodeURIComponent(r.id) + '/send', { expected_updated_at: r.updated_at }, 'اتبعت (أو اتسجل ممنوع لو نافذة الـ24 ساعة مقفولة — شوف المحادثة).'); }}>إرسال للأهل</button>}
            </div></td></tr>)}</tbody></DataTable>)}
      {listPage && <div className="screen-actions"><button type="button" className="link" disabled={!cursors.length} {...reasonAttrs(!cursors.length ? 'دي أول صفحة.' : null, 'progress-prev-reason')} onClick={() => setCursors(c => c.slice(0, -1))}>السابقة</button><span>صفحة {cursors.length + 1}</span><button type="button" className="link" disabled={!listPage.next_cursor} {...reasonAttrs(!listPage.next_cursor ? 'مفيش صفحة تالية.' : null, 'progress-next-reason')} onClick={() => { const next = listPage.next_cursor; if (next) setCursors(c => [...c, next]); }}>التالية</button>{!cursors.length && <DisabledReason id="progress-prev-reason">دي أول صفحة.</DisabledReason>}{!listPage.next_cursor && <DisabledReason id="progress-next-reason">مفيش صفحة تالية.</DisabledReason>}</div>}
    </section>
    <Feedback />
  </section>;
}

function ReportForm({ target, month, busy, onSave, onCancel }: { target: { subscription_id: string; name: string | null; report?: Report }; month: string; busy: boolean; onSave: (b: Record<string, unknown>) => void; onCancel: () => void }) {
  const r = target.report;
  const [from, setFrom] = useState(r?.memorized_from ?? ''), [to, setTo] = useState(r?.memorized_to ?? ''), [rating, setRating] = useState(String(r?.rating ?? 4)), [surah, setSurah] = useState(!!r?.surah_completed), [notes, setNotes] = useState(r?.teacher_notes ?? '');
  function submit(e: FormEvent) {
    e.preventDefault();
    onSave({ subscription_id: target.subscription_id, month: r?.month ?? month, memorized_from: from.trim() || null, memorized_to: to.trim() || null, rating: Number(rating), surah_completed: surah, teacher_notes: notes.trim() || null, ...(r ? { expected_updated_at: r.updated_at } : {}) });
  }
  return <section className="card"><h3>تقرير <NameText>{target.name}</NameText> — {r?.month ?? month}</h3>
    <form noValidate className="convo-send" onSubmit={submit}>
      <label>الحفظ من (سورة/آية أو جزء)<input value={from} maxLength={80} disabled={busy} onChange={e => setFrom(e.target.value)} /></label>
      <label>الحفظ لحد<input value={to} maxLength={80} disabled={busy} onChange={e => setTo(e.target.value)} /></label>
      <label>التقييم (1–5)<select value={rating} disabled={busy} onChange={e => setRating(e.target.value)}>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
      <label className="check"><input type="checkbox" checked={surah} disabled={busy} onChange={e => setSurah(e.target.checked)} /> ختم سورة الشهر ده</label>
      <label>ملاحظات المدرس<textarea rows={3} maxLength={1000} value={notes} disabled={busy} onChange={e => setNotes(e.target.value)} /></label>
      <div className="screen-actions"><button type="submit" disabled={busy}>حفظ</button><button type="button" className="link" onClick={onCancel}>إلغاء</button></div>
    </form></section>;
}
