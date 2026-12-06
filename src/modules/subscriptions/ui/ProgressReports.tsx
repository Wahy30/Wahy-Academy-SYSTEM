// تقرير التقدم الشهري: المدرس بيكتب لطلابه بس، والمتابعة بتراجع وتبعت لولي الأمر (المدرس ميقدرش يبعت).
import { useState, useEffect } from 'react';
import { api, type Me } from '../../../web/api';
import { can } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { DataTable, EmptyState, ErrorState, FilterBar, LoadingState, NameText, PageHeader, StatusBadge } from '../../../web/components';
import { DisabledReason, reasonAttrs } from '../../../web/disabled-reason';
import { SearchInput, useDebouncedValue } from '../../../web/search';
import { formatInstant } from '../../../web/format';
import { CONTENT_LABEL, SEND_LABEL } from './ProgressReportPage';
import { useAct, items } from '../../conversations/ui/shared';

interface Pending { month: string; items: { subscription_id: string; child_name: string | null; teacher_name: string }[] }
interface Report { id: string; subscription_id: string; family_id: string; family_name: string | null; child_name: string | null; teacher_name: string; month: string; memorized_from: string | null; memorized_to: string | null; rating: number; surah_completed: number; teacher_notes: string | null; support_points: string | null; next_month_plan: string | null; content_state: 'draft' | 'approved'; send_state: 'not_sent' | 'sent' | 'failed'; version: number; submitted_at: string; sent_to_parent_at: string | null; updated_at: string }
// فلتر الحالة على الحالتين: محتوى (مسودة/معتمد) أو إرسال (متبعتش/اتبعت/فشل).
const STATUS_OPTIONS = [{ value: '', label: 'كل الحالات' }, { value: 'draft', label: CONTENT_LABEL.draft }, { value: 'approved', label: CONTENT_LABEL.approved }, { value: 'not_sent', label: SEND_LABEL.not_sent }, { value: 'sent', label: SEND_LABEL.sent }, { value: 'failed', label: SEND_LABEL.failed }];
/** آخر 12 شهر كخيارات فلتر الشهر (YYYY-MM) — الشهر الحالي أول واحد. */
function monthOptions(now: Date): { value: string; label: string }[] {
  const out = [{ value: '', label: 'كل الشهور' }];
  for (let i = 0; i < 12; i++) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)); out.push({ value: d.toISOString().slice(0, 7), label: d.toISOString().slice(0, 7) }); }
  return out;
}

export function ProgressReports({ me, onOpen }: { me: Me; onOpen: (reportId: string) => void }) {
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
  const listPage = list.resource.status === 'ready' ? list.resource.data : null;
  return <section dir="rtl">
    <PageHeader title="تقارير التقدم الشهرية"><p className="hint">{reviewer ? 'راجع تقارير المدرسين وابعتها لولي الأمر. الإرسال بيحترم قواعد التواصل المسموح بيها (موافقة ولي الأمر والتوقيت).' : 'اكتب تقرير الشهر لكل طالب. المتابعة هي اللي بتراجعه وتبعته للأهل.'}</p></PageHeader>
    {writer && <section className="card"><h3>محتاجين تقرير الشهر ده {pending.resource.status === 'ready' && `(${pending.resource.data.month})`}</h3>
      {pending.resource.status === 'loading' && <LoadingState />}{pending.resource.status === 'error' && <ErrorState message={pending.resource.message} retry={pending.reload} />}
      {pending.resource.status === 'ready' && (items(pending.resource.data).length === 0 ? <EmptyState message="كل الطلاب ليهم تقرير الشهر ده." /> :
        <ul className="convo-list">{items(pending.resource.data).map(p => <li key={p.subscription_id}><NameText>{p.child_name}</NameText> · {p.teacher_name}
          <button type="button" className="link" disabled={busy} onClick={() => onOpen('new:' + p.subscription_id)}>اكتب التقرير</button></li>)}</ul>)}
    </section>}
    <section className="card"><h3>التقارير</h3>
      <FilterBar><SearchInput label="بحث باسم الطالب أو الأسرة أو المدرس" value={nameInput} onChange={setNameInput} placeholder="اكتب اسم الطالب أو الأسرة أو المدرس" />
        <label>الحالة<select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>{STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
        <label>الشهر<select value={monthFilter} onChange={e => setMonthFilter(e.target.value)}>{monthOptions(new Date()).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
        <button type="button" className="link" onClick={list.reload}>تحديث</button></FilterBar>
      {list.resource.status === 'loading' && <LoadingState />}{list.resource.status === 'error' && <ErrorState message={list.resource.message} retry={list.reload} />}
      {list.resource.status === 'ready' && (items(list.resource.data).length === 0 ? <EmptyState message={search || statusFilter || monthFilter ? 'مفيش تقارير مطابقة للفلتر.' : 'مفيش تقارير لسه.'} /> :
        <DataTable label="تقارير التقدم" mobileCards><thead><tr><th>الطالب</th><th>الأسرة</th><th>المدرس</th><th>الفترة</th><th>الحالة</th><th></th></tr></thead>
          <tbody>{items(list.resource.data).map(r => <tr key={r.id}>
            <td data-label="الطالب"><NameText>{r.child_name}</NameText></td>
            <td data-label="الأسرة"><NameText>{r.family_name ?? 'أسرة بدون اسم'}</NameText></td>
            <td data-label="المدرس"><NameText>{r.teacher_name}</NameText></td>
            <td data-label="الفترة">{r.month}{r.version > 1 ? ` · نسخة ${r.version}` : ''}</td>
            <td data-label="الحالة"><div className="report-badges"><StatusBadge>{CONTENT_LABEL[r.content_state]}</StatusBadge><StatusBadge>{SEND_LABEL[r.send_state]}</StatusBadge></div>
              {r.sent_to_parent_at && <div className="hint">اتبعت {formatInstant(r.sent_to_parent_at)}</div>}</td>
            <td><div className="screen-actions">
              <button type="button" className="link" onClick={() => onOpen(r.id)}>{r.content_state === 'draft' ? 'فتح وكتابة' : 'فتح التقرير'}</button>
            </div></td></tr>)}</tbody></DataTable>)}
      {listPage && <div className="screen-actions"><button type="button" className="link" disabled={!cursors.length} {...reasonAttrs(!cursors.length ? 'دي أول صفحة.' : null, 'progress-prev-reason')} onClick={() => setCursors(c => c.slice(0, -1))}>السابقة</button><span>صفحة {cursors.length + 1}</span><button type="button" className="link" disabled={!listPage.next_cursor} {...reasonAttrs(!listPage.next_cursor ? 'مفيش صفحة تالية.' : null, 'progress-next-reason')} onClick={() => { const next = listPage.next_cursor; if (next) setCursors(c => [...c, next]); }}>التالية</button>{!cursors.length && <DisabledReason id="progress-prev-reason">دي أول صفحة.</DisabledReason>}{!listPage.next_cursor && <DisabledReason id="progress-next-reason">مفيش صفحة تالية.</DisabledReason>}</div>}
    </section>
    <Feedback />
  </section>;
}
