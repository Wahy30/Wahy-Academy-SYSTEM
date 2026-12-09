// تقرير التقدم الشهري: المدرس بيكتب لطلابه بس، والمتابعة بتراجع وتبعت لولي الأمر (المدرس ميقدرش يبعت).
import { useState, useEffect } from 'react';
import { api, type Me } from '../../../web/api';
import { can } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { EmptyState, ErrorState, FilterBar, LoadingState, NameText, PageHeader, StatusBadge, RefreshButton, LinkButton } from '../../../web/ui';
import { SearchInput, useDebouncedValue } from '../../../web/search';
import { ListView } from '../../../web/list/ListView';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { CursorPager } from '../../../web/control-panel/CursorPager';
import { FilterSelect, filterFacets, optionLabel, type FilterOption } from '../../../web/control-panel/FilterControls';
import { formatInstant, packageText } from '../../../web/format';
import { CONTENT_LABEL, SEND_LABEL } from './ProgressReportPage';
import { useAct, items } from '../../conversations/ui/shared';
import { CONTENT_TONE, SEND_TONE } from './ProgressReportPage';

interface Pending { month: string; items: { subscription_id: string; child_name: string | null; teacher_name: string; package_key?: string | null; lesson_minutes: number | null; lessons_per_week: number | null; start_date: string | null }[] }
interface Report { id: string; subscription_id: string; family_id: string; family_name: string | null; child_name: string | null; teacher_name: string; month: string; memorized_from: string | null; memorized_to: string | null; rating: number; surah_completed: number; teacher_notes: string | null; support_points: string | null; next_month_plan: string | null; content_state: 'draft' | 'approved'; send_state: 'not_sent' | 'sent' | 'failed'; version: number; submitted_at: string; sent_to_parent_at: string | null; updated_at: string }
// فلتر الحالة على الحالتين: محتوى (مسودة/معتمد) أو إرسال (متبعتش/اتبعت/فشل).
const STATUS_OPTIONS: FilterOption[] = [{ value: 'draft', label: CONTENT_LABEL.draft }, { value: 'approved', label: CONTENT_LABEL.approved }, { value: 'not_sent', label: SEND_LABEL.not_sent }, { value: 'sent', label: SEND_LABEL.sent }, { value: 'failed', label: SEND_LABEL.failed }];
/** آخر 12 شهر كخيارات فلتر الشهر (YYYY-MM) — الشهر الحالي أول واحد. */
function monthOptions(now: Date): FilterOption[] {
  const out: FilterOption[] = [];
  for (let i = 0; i < 12; i++) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)); out.push({ value: d.toISOString().slice(0, 7), label: d.toISOString().slice(0, 7) }); }
  return out;
}

export function ProgressReports({ me, onOpen, onOpenMonthly }: { me: Me; onOpen: (reportId: string, month?: string) => void; onOpenMonthly?: () => void }) {
  const pending = useResource<Pending>('progress-pending', s => api('GET', '/progress-reports/pending', undefined, s));
  const pendingMonth = pending.resource.status === 'ready' ? pending.resource.data.month : undefined;
  const [nameInput, setNameInput] = useState(''), [statusFilter, setStatusFilter] = useState(''), [monthFilter, setMonthFilter] = useState(''), [cursors, setCursors] = useState<{ id: string; offset: number }[]>([]);
  const search = useDebouncedValue(nameInput.trim()), cursor = cursors.at(-1)?.id;
  useEffect(() => { setCursors([]); }, [search, statusFilter, monthFilter]);
  const list = useResource<{ items: Report[]; next_cursor: string | null; total?: number }>('progress-list:' + JSON.stringify([search, statusFilter, monthFilter, cursor ?? null]), s => {
    const qs = new URLSearchParams();
    if (search) qs.set('q', search);
    if (statusFilter) qs.set('status', statusFilter);
    if (monthFilter) qs.set('month', monthFilter);
    if (cursor) qs.set('cursor', cursor);
    const q = qs.toString();
    return api('GET', '/progress-reports' + (q ? '?' + q : ''), undefined, s);
  });
  const reloadAll = () => { pending.reload(); list.reload(); };
  const { busy, Feedback } = useAct(reloadAll);
  const writer = can(me, 'progressReports.write'), reviewer = can(me, 'progressReports.review');
  const listPage = list.resource.status === 'ready' ? list.resource.data : null;
  const months = monthOptions(new Date());
  // شريط التحكم المشترك (B–D): البحث والفلاتر والترقيم بيتسجّلوا في الشريط، والشاشة بترسمهم بنفسها بس لو مفيش شريط.
  const filters = <>
    <FilterSelect label="الحالة" value={statusFilter} options={STATUS_OPTIONS} allLabel="كل الحالات" onChange={setStatusFilter} />
    <FilterSelect label="الشهر" value={monthFilter} options={months} allLabel="كل الشهور" onChange={setMonthFilter} />
  </>;
  const facets = filterFacets([
    { id: 'status', label: 'الحالة', value: statusFilter, display: optionLabel(STATUS_OPTIONS, statusFilter), onRemove: () => setStatusFilter('') },
    { id: 'month', label: 'الشهر', value: monthFilter, onRemove: () => setMonthFilter('') },
  ]);
  const actions = <RefreshButton onClick={list.reload} />;
  // السيرفر بيرجّع الإجمالي على نفس الفلتر، فالترقيم بيكتب المدى زي الفواتير بدل «صفحة N».
  const offset = cursors.at(-1)?.offset ?? 0, loaded = listPage?.items.length ?? 0;
  const cursorPager = listPage ? { count: cursors.length, next: listPage.next_cursor, total: listPage.total, from: loaded ? offset + 1 : 0, to: offset + loaded, onBack: () => setCursors(c => c.slice(0, -1)), onNext: (next: string) => setCursors(c => [...c, { id: next, offset: offset + loaded }]) } : undefined;
  const searchCfg = { label: 'بحث باسم الطالب أو الأسرة أو المدرس', value: nameInput, onChange: setNameInput, placeholder: 'اكتب اسم الطالب أو الأسرة أو المدرس' };
  const registered = useToolbar({ search: searchCfg, filters, facets, actions, cursorPager }, JSON.stringify([nameInput, statusFilter, monthFilter, cursors, list.resource.status, cursorPager?.next ?? null]));
  return <section dir="rtl">
    <PageHeader>{onOpenMonthly && <LinkButton type="button" onClick={onOpenMonthly}>ملخص الشهر</LinkButton>}<p className="hint">{reviewer ? 'راجع تقارير المدرسين وابعتها لولي الأمر. الإرسال بيحترم قواعد التواصل المسموح بيها (موافقة ولي الأمر والتوقيت).' : 'اكتب تقرير الشهر لكل طالب. المتابعة هي اللي بتراجعه وتبعته للأهل.'}</p></PageHeader>
    {writer && <section><h3>محتاجين تقرير الشهر ده {pending.resource.status === 'ready' && `(${pending.resource.data.month})`}</h3>
      {pending.resource.status === 'loading' && <LoadingState />}{pending.resource.status === 'error' && <ErrorState code={pending.resource.code} read network={pending.resource.network} retry={pending.reload} />}
      {pending.resource.status === 'ready' && (items(pending.resource.data).length === 0 ? <EmptyState message="كل الطلاب ليهم تقرير الشهر ده." /> :
        <ul className="convo-list">{items(pending.resource.data).map(p => <li key={p.subscription_id}><NameText>{p.child_name}</NameText> · {p.teacher_name}
          {/* الطفل ممكن يكون ليه اشتراكين في نفس الشهر: الصف مفتاحه الاشتراك، والباقة وتاريخ البداية هما اللي بيفرّقوه. */}
          {(() => { const pkg = packageText(p.lesson_minutes, p.lessons_per_week); return <>{pkg ? <> · <bdi>{pkg}</bdi></> : null}{p.start_date ? <> · من <bdi>{p.start_date}</bdi></> : null}</>; })()}
          {/* الشهر لازم يتبعت مع الاشتراك: صفحة التقرير الجديد مبتعرفش الشهر من غيره، والحفظ كان بيترفض (اختبار القبول 7 ديسمبر). */}
          <LinkButton type="button" disabled={busy} onClick={() => onOpen('new:' + p.subscription_id, pendingMonth)}>اكتب التقرير</LinkButton></li>)}</ul>)}
    </section>}
    <section><h3>التقارير</h3>
      {!registered && <FilterBar><SearchInput {...searchCfg} />{filters}{actions}</FilterBar>}
      {list.resource.status === 'loading' && <LoadingState />}{list.resource.status === 'error' && <ErrorState code={list.resource.code} read network={list.resource.network} retry={list.reload} />}
      {listPage && <ListView label="تقارير التقدم" rows={items(listPage)} rowKey={r => r.id} tableLayout="responsive"
        empty={<EmptyState message={search || statusFilter || monthFilter ? 'مفيش تقارير مطابقة للفلتر.' : 'مفيش تقارير لسه.'} />}
        columns={[
          // الفترة أول عمود (طلب أحمد 7 ديسمبر)؛ السيرفر بيرتب الأحدث شهر الأول.
          { key: 'month', label: 'الفترة', render: r => <>{r.month}{r.version > 1 ? ` · نسخة ${r.version}` : ''}</> },
          { key: 'child', label: 'الطالب', render: r => <NameText>{r.child_name}</NameText> },
          { key: 'family', label: 'الأسرة', render: r => <NameText>{r.family_name ?? 'أسرة بدون اسم'}</NameText> },
          { key: 'teacher', label: 'المدرس', render: r => <NameText>{r.teacher_name}</NameText> },
          { key: 'state', label: 'الحالة', render: r => <><div className="report-badges"><StatusBadge tone={CONTENT_TONE[r.content_state]}>{CONTENT_LABEL[r.content_state]}</StatusBadge><StatusBadge tone={SEND_TONE[r.send_state]}>{SEND_LABEL[r.send_state]}</StatusBadge></div>
            {r.sent_to_parent_at && <div className="hint">اتبعت {formatInstant(r.sent_to_parent_at)}</div>}</> },
          { key: 'open', label: '', mobileLabel: null, render: r => <div className="screen-actions"><LinkButton type="button" onClick={() => onOpen(r.id)}>{r.content_state === 'draft' ? 'فتح وكتابة' : 'فتح التقرير'}</LinkButton></div> },
        ]} />}
      {!registered && cursorPager && <CursorPager {...cursorPager} className="screen-actions" previousClassName="link" nextClassName="link" reasonPrefix="progress" />}
    </section>
    <Feedback />
  </section>;
}
