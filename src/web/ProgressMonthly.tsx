// تقرير التقدم الشهري — ملخص شهر واحد (٩ ديسمبر ٢٠٢٦). الشاشة في طبقة الشِل: قراءة بس من نفس الـAPI
// ومفيش استيراد من موديول — عشان الحارس ما يزودش دين (أ): تغطية + توزيع تقييمات + حضور من الsnapshot + قايمة الناقص.
// الشاشة للقراءة بس: مفيش إرسال ومفيش طباعة. الإرسال لولي الأمر مساره شاشة التقرير نفسها (sendReport).
// القاعدة اللي أحمد بيفرضها: مفيش رقم بديل عن «مفيش بيانات» — الشهر من غير معتمد بيتكتب بالكلام مع اسم المسؤول،
// ومفيش صفر مكان المتوسط، ومفيش شرطة مكان العدد.
import { useState } from 'react';
import { api, type Me } from './api';
import { useResource } from './useResource';
import { EmptyState, ErrorState, LoadingState, LinkButton, PageHeader, Panel } from './ui';
import { ListView } from './list/ListView';
import { CompareBars, ProgressBar } from './charts/Charts';
import { numberText, periodMonthText, todayInCairo } from './format';

interface MissingItem { subscription_id: string; child_id: string; child_name: string | null; family_name: string | null; teacher_name: string | null; package_key: string | null; lesson_minutes: number | null; lessons_per_week: number | null; start_date: string | null; state: 'draft' | 'missing'; owner: 'supervisor' | 'teacher'; days_late: number }
interface Monthly {
  month: string; today: string; future: boolean; due_date: string; fill_day: number;
  coverage: { required: number; written: number; approved: number; draft: number; missing: number };
  rating: { distribution: { rating: number; count: number }[]; total: number; average: number | null; surah_completed: number };
  attendance: { held: number; student_absent: number; teacher_absent: number; cancelled: number; rescheduled: number; minutes: number; from_reports: number };
  missing: { count: number; items: MissingItem[] };
  empty: boolean;
}

const STATE_LABEL: Record<MissingItem['state'], string> = { draft: 'مسودة مستنية اعتماد', missing: 'مفيش تقرير' };
// المسؤول بالكلام مش بكود صلاحية — الشاشة دي عربية كلها.
const OWNER_LABEL: Record<MissingItem['owner'], string> = { supervisor: 'المشرف الأكاديمي', teacher: 'المدرس' };
const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);
const shiftMonth = (month: string, by: number) => { const d = new Date(`${month}-01T00:00:00.000Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7); };

export function ProgressMonthly({ me }: { me: Me }) {
  void me;
  const current = todayInCairo().slice(0, 7);
  const [month, setMonth] = useState(current);
  const res = useResource<Monthly>('progress-monthly:' + month, s => api('GET', `/progress-reports/monthly?month=${month}`, undefined, s));
  const data = res.resource.status === 'ready' ? res.resource.data : null;
  const canNext = month < current;
  return <section dir="rtl">
    <PageHeader><p className="hint">ملخص شهر واحد: التغطية والتقييمات والحضور واللي ناقص. الشاشة للقراءة بس — الإرسال لولي الأمر من شاشة التقرير.</p></PageHeader>

    <Panel variant="card" title="الشهر">
      <div className="screen-actions">
        <LinkButton type="button" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="الشهر السابق">›</LinkButton>
        <bdi>{periodMonthText(month)}</bdi>
        {canNext
          ? <LinkButton type="button" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="الشهر التالي">‹</LinkButton>
          : <span className="hint" role="status">الشهر اللي بعده لسه ما بدأش</span>}
        {month !== current && <LinkButton type="button" onClick={() => setMonth(current)}>الشهر الحالي</LinkButton>}
      </div>
      <p className="hint">شهر واحد بس. المدى مش في المرحلة الأولى.</p>
    </Panel>

    {res.resource.status === 'loading' && <LoadingState />}
    {res.resource.status === 'error' && <ErrorState code={res.resource.code} read network={res.resource.network} retry={res.reload} />}

    {data && <>
      <div className="screen-grid">
        <Panel variant="card" title="مطالبين بتقرير"><b>{numberText(data.coverage.required)}</b></Panel>
        <Panel variant="card" title="اتكتب">
          <b>{numberText(data.coverage.written)}</b>
          <ProgressBar value={data.coverage.written} max={data.coverage.required} label="اتكتب من المطالبين" text={`${numberText(data.coverage.written)} من ${numberText(data.coverage.required)}`} />
        </Panel>
        <Panel variant="card" title="معتمد">
          <b>{numberText(data.coverage.approved)}</b>
          <ProgressBar value={data.coverage.approved} max={data.coverage.required} label="معتمد من المطالبين" text={`${numberText(data.coverage.approved)} من ${numberText(data.coverage.required)}`} />
        </Panel>
        <Panel variant="card" title="من غير تقرير"><b>{numberText(data.coverage.missing)}</b></Panel>
      </div>

      <Panel variant="card" title="توزيع التقييمات" hint={`المعتمد بس — ${numberText(data.rating.total)} من ${numberText(data.coverage.required)}`}>
        {data.rating.total === 0
          ? <EmptyState message="مفيش تقرير معتمد للشهر ده." />
          : <>
            <CompareBars ariaLabel="توزيع التقييمات" items={data.rating.distribution.map(d => ({ label: stars(d.rating), value: d.count, text: `${numberText(d.count)} تقرير` }))} />
            {/* الحساب مكتوب عشان أي حد يقرا يلاقيه مقفول من غير ما يجمّع بنفسه */}
            <p className="hint">المجموع {numberText(data.rating.total)} = عدد التقارير المعتمدة</p>
            <p>متوسط التقييم {numberText(data.rating.average)} · ختموا سورة: {numberText(data.rating.surah_completed)}</p>
          </>}
      </Panel>

      <Panel variant="card" title="الحضور في الشهر" hint={`زي ما اتسجل وقت كتابة التقرير — من ${numberText(data.attendance.from_reports)} تقرير مكتوب`}>
        <dl className="detail-list">
          <div><dt>محضورة</dt><dd>{numberText(data.attendance.held)}</dd></div>
          <div><dt>غياب طالب</dt><dd>{numberText(data.attendance.student_absent)}</dd></div>
          <div><dt>غياب مدرس</dt><dd>{numberText(data.attendance.teacher_absent)}</dd></div>
          <div><dt>ملغية</dt><dd>{numberText(data.attendance.cancelled)}</dd></div>
          <div><dt>مؤجلة</dt><dd>{numberText(data.attendance.rescheduled)}</dd></div>
          <div><dt>دقائق محضورة</dt><dd>{numberText(data.attendance.minutes)}</dd></div>
        </dl>
      </Panel>

      {data.empty && <Panel variant="card" title={`مفيش تقرير معتمد لشهر ${periodMonthText(data.month)}`}>
        <p>{numberText(data.coverage.draft)} مسودة مستنية اعتماد، و{numberText(data.coverage.missing)} طالب لسه من غير تقرير.</p>
        <p className="hint">اللي بيقدر يعتمد ويبعت: المشرف الأكاديمي.</p>
      </Panel>}

      <section>
        <h3>الناقص — {numberText(data.missing.count)}</h3>
        <ListView label="الطلاب اللي ليهم تقرير ناقص" rows={data.missing.items} rowKey={r => r.subscription_id} tableLayout="responsive"
          empty={<EmptyState message={data.coverage.required === 0 ? 'مفيش طلاب مطالبين بتقرير الشهر ده.' : 'كل الطلاب المطالبين ليهم تقرير معتمد الشهر ده.'} />}
          columns={[
            { key: 'child', label: 'الطفل', render: r => <>{r.child_name ?? 'بدون اسم'}</> },
            // الباقة وتاريخ البداية مش زينة: الطفل ممكن يكون ليه اشتراكين، والصفين بيتفرّقوا بيهم.
            { key: 'package', label: 'الباقة', render: r => r.lesson_minutes === null || r.lessons_per_week === null
              ? <>بدون باقة</>
              : <bdi>{numberText(r.lesson_minutes)} دقيقة · {numberText(r.lessons_per_week)} حصة/أسبوع</bdi> },
            { key: 'since', label: 'من', render: r => <bdi>{r.start_date ?? 'بدون تاريخ'}</bdi> },
            { key: 'family', label: 'ولي الأمر', render: r => <>{r.family_name ?? 'أسرة بدون اسم'}</> },
            { key: 'teacher', label: 'المدرس', render: r => <>{r.teacher_name ?? 'بدون اسم'}</> },
            { key: 'state', label: 'آخر حالة', render: r => <>{STATE_LABEL[r.state]}</> },
            { key: 'late', label: 'متأخر', render: r => <>{r.days_late > 0 ? `${numberText(r.days_late)} يوم` : 'في الميعاد'}</> },
            { key: 'owner', label: 'المسؤول', render: r => <>{OWNER_LABEL[r.owner]}</> },
          ]} />
        {data.missing.count > 0 && <p className="hint">ميعاد الإدخال: يوم {numberText(data.fill_day)} من الشهر.</p>}
      </section>

      <p className="hint">الطباعة والإرسال مش في المرحلة الأولى. الإرسال لولي الأمر من شاشة التقرير نفسها.</p>
    </>}
  </section>;
}
