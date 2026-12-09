// كشف المدرس الشهري — ٢٣٩أ (٩ ديسمبر ٢٠٢٦). الشاشة في طبقة الشِل زي ملخص الشهر: قراءة بس من نفس الـAPI.
// القاعدة نفسها: الأرقام بتقفل (الست حالات = عدد الحصص · معتمد + مسودة = مكتوب)، ومفيش متوسط بديل عن «مفيش تقرير معتمد».
import { useState } from 'react';
import { api, type Me } from './api';
import { useResource } from './useResource';
import { EmptyState, ErrorState, LoadingState, LinkButton, PageHeader, Panel } from './ui';
import { ListView } from './list/ListView';
import { numberText, periodMonthText, todayInCairo } from './format';

interface TeacherRow {
  teacher_id: string; teacher_name: string | null; students: number; lessons_total: number;
  scheduled: number; held: number; student_absent: number; teacher_absent: number; cancelled: number; rescheduled: number;
  minutes: number; written: number; approved: number; draft: number; rating_average: number | null;
}
interface Sheet {
  month: string; today: string; future: boolean; teachers: TeacherRow[];
  totals: { teachers: number; students: number; lessons_total: number; scheduled: number; held: number; student_absent: number; teacher_absent: number; cancelled: number; rescheduled: number; minutes: number; written: number; approved: number; draft: number };
}
const shiftMonth = (month: string, by: number) => { const d = new Date(`${month}-01T00:00:00.000Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7); };
const hoursText = (minutes: number) => `${numberText(Math.floor(minutes / 60))} ساعة ${numberText(minutes % 60)} دقيقة`;

export function TeacherMonthly({ me }: { me: Me }) {
  void me;
  const current = todayInCairo().slice(0, 7);
  const [month, setMonth] = useState(current);
  const res = useResource<Sheet>('teacher-monthly:' + month, s => api('GET', `/subscriptions/teacher-monthly?month=${month}`, undefined, s));
  const data = res.resource.status === 'ready' ? res.resource.data : null;
  const canNext = month < current;
  const closes = data ? data.teachers.every(t => t.scheduled + t.held + t.student_absent + t.teacher_absent + t.cancelled + t.rescheduled === t.lessons_total) : true;
  return <section dir="rtl">
    <PageHeader><p className="hint">حصص كل مدرس وحضوره وتقاريره في شهر واحد. الشاشة للقراءة بس.</p></PageHeader>

    <Panel variant="card" title="الشهر">
      <div className="screen-actions">
        <LinkButton type="button" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="الشهر السابق">›</LinkButton>
        <bdi>{periodMonthText(month)}</bdi>
        {canNext ? <LinkButton type="button" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="الشهر التالي">‹</LinkButton>
          : <span className="hint" role="status">الشهر اللي بعده لسه ما بدأش</span>}
        {month !== current && <LinkButton type="button" onClick={() => setMonth(current)}>الشهر الحالي</LinkButton>}
      </div>
    </Panel>

    {res.resource.status === 'loading' && <LoadingState />}
    {res.resource.status === 'error' && <ErrorState code={res.resource.code} read network={res.resource.network} retry={res.reload} />}

    {data && <>
      <div className="screen-grid">
        <Panel variant="card" title="مدرسين"><b>{numberText(data.totals.teachers)}</b></Panel>
        <Panel variant="card" title="طلاب"><b>{numberText(data.totals.students)}</b></Panel>
        <Panel variant="card" title="حصص"><b>{numberText(data.totals.lessons_total)}</b></Panel>
        <Panel variant="card" title="ساعات محضورة"><b>{hoursText(data.totals.minutes)}</b></Panel>
      </div>

      <section>
        <h3>الكشف</h3>
        <ListView label="كشف المدرس الشهري" rows={data.teachers} rowKey={r => r.teacher_id} tableLayout="responsive"
          empty={<EmptyState message="مفيش مدرسين ليهم حصص في الشهر ده." />}
          columns={[
            { key: 'teacher', label: 'المدرس', render: r => <>{r.teacher_name ?? 'بدون اسم'}</> },
            { key: 'students', label: 'طلاب', render: r => <>{numberText(r.students)}</> },
            { key: 'lessons', label: 'حصص', render: r => <>{numberText(r.lessons_total)}</> },
            { key: 'held', label: 'محضورة', render: r => <>{numberText(r.held)}</> },
            { key: 'absences', label: 'غياب (طالب/مدرس)', render: r => <>{numberText(r.student_absent)} / {numberText(r.teacher_absent)}</> },
            { key: 'cancelled', label: 'ملغية/مؤجلة', render: r => <>{numberText(r.cancelled)} / {numberText(r.rescheduled)}</> },
            { key: 'minutes', label: 'ساعات محضورة', render: r => <>{hoursText(r.minutes)}</> },
            { key: 'reports', label: 'تقارير (معتمد/مسودة)', render: r => <>{numberText(r.approved)} / {numberText(r.draft)}</> },
            { key: 'rating', label: 'متوسط التقييم', render: r => <>{r.rating_average === null ? 'مفيش تقرير معتمد' : numberText(r.rating_average)}</> },
          ]} />
      </section>

      <p className="hint">
        {closes ? 'الأرقام بتقفل: مجموع الحالات = عدد الحصص في كل صف.' : 'فيه صف مجموع حالاته مش مطابق لعدد حصصه — بلّغ.'}
        {' '}المتوسط على التقارير المعتمدة بس.
      </p>
    </>}
  </section>;
}
