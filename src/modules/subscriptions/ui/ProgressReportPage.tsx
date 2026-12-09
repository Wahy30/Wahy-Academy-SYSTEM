// صفحة كتابة تقرير التقدم — صفحة كاملة مش لوحة تحت القايمة (قرار 06/12/2026).
// فورم منظم: الأرقام (حضور الحصص) بتيجي من النظام ومش بتتكتب هنا، و«نقاط تحتاج دعم» و«خطة الشهر الجاي» إجباريين للاعتماد.
// ٩ ديسمبر ٢٠٢٦ (R-27/R-69/R-80): المحرر بيتفتح بالاشتراك (`#/progressReport?sub=..&month=..`) — الأسماء والأرقام
// بتيجي من سياق الاشتراك من السيرفر. قبل كده الصفحة كانت بترسم محرر كامل بأسماء «غير محدد» لأنها مكانتش بتقرا الاشتراك.
import { Panel, ActionButton, LOCAL_ACTION, EmptyState, ErrorState, LoadingState, NameText, PageHeader, StatusBadge, useConfirm, LabelSelect, LinkButton } from '../../../web/ui';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { useEffect, useState, type FormEvent } from 'react';
import { api, type Me } from '../../../web/api';
import { can } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { useAct } from '../../conversations/ui/shared';
import { recordPanel, useToolbar } from '../../../web/shell/ControlPanel';
import { useRecordTitle } from '../../../web/page-title';
import { CheckField, TextArea, TextField } from '../../../web/form';

type Report = {
  id: string; subscription_id: string; family_id: string; child_id: string; teacher_id: string; month: string;
  memorized_from: string | null; memorized_to: string | null; level_key: string | null; rating: number; surah_completed: number;
  teacher_notes: string | null; support_points: string | null; next_month_plan: string | null;
  content_state: 'draft' | 'approved'; send_state: 'not_sent' | 'sent' | 'failed';
  approved_by: string | null; approved_at: string | null; send_error: string | null;
  version: number; supersedes_id: string | null; superseded_by_id: string | null; correction_reason: string | null;
  created_by: string | null; updated_at: string; sent_to_parent_at: string | null;
};
type Numbers = { attendance: { held: number; student_absent: number; teacher_absent: number; cancelled: number; rescheduled: number; minutes: number }; metrics: { lessons_total: number } };
type Detail = { report: Report; numbers: Numbers; child_name: string | null; family_name: string | null; teacher_name: string | null };
/** اللي الصفحة بترسمه: تقرير (أو null للتقرير الجديد) + أرقام الشهر + أسماء العرض. */
type Loaded = { report: Report | null; numbers: Numbers; child_name: string | null; family_name: string | null; teacher_name: string | null };
/** سياق المحرر الجديد (GET /subscriptions/:id/progress-report): نفس شكل التفاصيل + الشهر اللي السيرفر حسبه. */
type ReportContext = { subscription_id: string; month: string; child_name: string | null; family_name: string | null; teacher_name: string | null; numbers: Numbers; report: Report | null };

// مقياس 7 ديسمبر: المحتوى «معتمد» أخضر (قرار أحمد 7 ديسمبر 2026: «معتمد» أخضر في السيستم كله —
// كان تيل هنا وأخضر في المرتبات)، والإرسال «اتبعت» أخضر و«فشل» أحمر.
export const CONTENT_TONE: Record<string, 'neutral' | 'success'> = { draft: 'neutral', approved: 'success' };
export const SEND_TONE: Record<string, 'neutral' | 'success' | 'danger'> = { not_sent: 'neutral', sent: 'success', failed: 'danger' };
export const CONTENT_LABEL = { draft: 'مسودة', approved: 'معتمد' } as const;
// «اتبعت» مش «اتسلّم»: معناها إن قناة الإرسال قبلت الرسالة (قرار 06/12/2026).
export const SEND_LABEL = { not_sent: 'متبعتش', sent: 'اتبعت', failed: 'الإرسال فشل' } as const;
/** التقييم مطلوب في السيرفر (1–5)، فمش بيتحدد من نفسه: الموظف هو اللي بيختاره (٩ ديسمبر ٢٠٢٦، QA). */
const RATING_REASON = 'اختار التقييم الأول (1 لـ5) قبل الحفظ.';

/** الاعتماد للمشرف الأكاديمي: مالك أو أدمن، ومش اللي كتب التقرير (نفس قاعدة السيرفر).
 *  من ٩ ديسمبر ٢٠٢٦ الاعتماد صلاحية صريحة (progressReports.approve) — الإرسال لسه progressReports.review. */
const canApprove = (me: Me, r: Report) => can(me, 'progressReports.approve') && (me.user.role === 'owner' || me.user.role === 'admin') && r.created_by !== me.user.id && r.created_by !== 'user:' + me.user.id;

export function ProgressReportPage({ me, reportId, sub, month, onBack }: { me: Me; reportId?: string; sub?: string; month?: string; onBack: () => void }) {
  // مفتاح null = مفيش تحميل بالـid. التقرير الجديد بيتقرا بسياق الاشتراك (sub) مش بمحرر فاضي.
  const detail = useResource<Detail>(reportId ? 'report:' + reportId : null, s => api('GET', '/progress-reports/' + encodeURIComponent(reportId!), undefined, s));
  const contextKey = !reportId && sub ? 'report-context:' + sub + ':' + (month ?? '') : null;
  const context = useResource<ReportContext>(contextKey, s => api('GET', '/subscriptions/' + encodeURIComponent(sub!) + '/progress-report' + (month ? '?month=' + encodeURIComponent(month) : ''), undefined, s));
  const ctx = context.resource.status === 'ready' ? context.resource.data : null;
  // المسودة الحية للشهر ده (لو موجودة) بتيجي مع السياق، فبتتفتح للتعديل بدل ما محرر فاضي يكتب فوقها.
  const data: Loaded | null = detail.resource.status === 'ready' ? detail.resource.data
    : ctx ? { report: ctx.report, numbers: ctx.numbers, child_name: ctx.child_name, family_name: ctx.family_name, teacher_name: ctx.teacher_name } : null;
  const r = data?.report ?? null;
  const { act, busy, Feedback } = useAct(() => { detail.reload(); context.reload(); });
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [rating, setRating] = useState(''), [surah, setSurah] = useState(false);
  const [notes, setNotes] = useState(''), [support, setSupport] = useState(''), [plan, setPlan] = useState(''), [reason, setReason] = useState('');
  useEffect(() => { // الفورم بيتملى من التقرير لما يوصل
    if (!r) return;
    setFrom(r.memorized_from ?? ''); setTo(r.memorized_to ?? ''); setRating(r.rating ? String(r.rating) : ''); setSurah(!!r.surah_completed);
    setNotes(r.teacher_notes ?? ''); setSupport(r.support_points ?? ''); setPlan(r.next_month_plan ?? '');
  }, [r?.id, r?.updated_at]);
  const writer = can(me, 'progressReports.write');
  const confirm = useConfirm();
  // مصدر التحميل الظاهر: التقرير بالـid، أو سياق الاشتراك لما يكون تقرير جديد.
  const active = reportId ? detail : context;
  const loading = active.resource.status === 'loading';
  const failed = active.resource.status === 'error' ? active.resource : null;
  const childName = data?.child_name ?? null;
  const reportMonth = r?.month ?? month ?? ctx?.month ?? '';
  // شريط التحكم المشترك: المسار بييجي من الشل (القسم › تقارير التقدم › التقرير)، مش مسار خاص بالصفحة.
  const recordLabel = r ? 'تقرير ' + (childName ?? 'طالب بدون اسم') + ' · ' + r.month : reportId ? null : 'تقرير جديد' + (reportMonth ? ' · ' + reportMonth : '');
  useToolbar(recordPanel(recordLabel, onBack), JSON.stringify([recordLabel]));
  // عنوان الصفحة = اسم التقرير من الداتا (الطفل والشهر) لما يوصل؛ قبل كده اسم المسار العام.
  useRecordTitle(recordLabel);
  const locked = !!r && (r.content_state === 'approved' || r.send_state === 'sent');
  // سبب التعطيل محسوب من نفس الشرط اللي بيعطّل الحقول: مقفول ≠ بيتحفظ.
  const fieldReason = locked ? 'التقرير معتمد أو اتبعت، فمينفعش يتعدّل. التصحيح بيعمل نسخة جديدة موثّق بسبب.' : busy ? 'جاري الحفظ — استنى لحد ما يخلص.' : null;
  const requiredMissing = !support.trim() || !plan.trim();
  const ratingMissing = !rating;
  const saveBody = () => ({
    subscription_id: r?.subscription_id ?? sub, month: reportMonth, memorized_from: from.trim() || null, memorized_to: to.trim() || null,
    level_key: r?.level_key ?? null, rating: Number(rating), surah_completed: surah, teacher_notes: notes.trim() || null,
    support_points: support.trim() || null, next_month_plan: plan.trim() || null, ...(r ? { expected_updated_at: r.updated_at } : {}),
  });
  async function save(e: FormEvent) {
    e.preventDefault();
    if (locked || ratingMissing) return;
    if (await act('POST', '/progress-reports', saveBody(), 'اتحفظت المسودة.')) { if (!r) onBack(); else detail.reload(); }
  }
  // فتح الصفحة من غير تقرير ولا اشتراك: مفيش حاجة تتكتب، فالحالة الإرشادية بدل محرر كله «غير محدد».
  if (!reportId && !sub) return <section dir="rtl" className="report-page">
    <PageHeader title="تقرير تقدم" />
    <Panel>
      <EmptyState title="مفيش تقرير مفتوح" message="الصفحة دي بتتفتح من «تقارير التقدم»: اختار الطالب اللي محتاج تقرير الشهر ده من قايمة «محتاجين تقرير الشهر ده»، أو افتحها من صفحة اشتراكه." />
      <div className="screen-actions"><LinkButton type="button" onClick={onBack}>رجوع لقايمة التقارير</LinkButton></div>
    </Panel>
  </section>;
  // الاسم بيتكتب «بيتحمّل…» وهو جاي، مش «غير محدد» — «غير محدد» معناها إن الاشتراك فعلًا ملوش طالب.
  const fact = (v: string | null | undefined, fallback = 'غير محدد') => <NameText>{v ?? (loading ? 'بيتحمّل…' : fallback)}</NameText>;
  return <section dir="rtl" className="report-page">
    <PageHeader title={r ? 'تقرير ' + (childName ?? '') + ' · ' + r.month : 'تقرير جديد' + (reportMonth ? ' · ' + reportMonth : '')}>
      <LinkButton type="button" onClick={onBack}>رجوع لقايمة التقارير</LinkButton>
    </PageHeader>
    {loading && <LoadingState />}
    {failed && <ErrorState code={failed.code} read network={failed.network} retry={active.reload} />}
    {!failed && <>
      <Panel className="report-head">
        <dl className="report-facts">
          <div><dt>الطالب</dt><dd>{fact(data?.child_name)}</dd></div>
          <div><dt>الأسرة</dt><dd>{fact(data?.family_name, 'أسرة بدون اسم')}</dd></div>
          <div><dt>المدرس</dt><dd>{fact(data?.teacher_name)}</dd></div>
          <div><dt>الفترة</dt><dd>{reportMonth || 'غير محدد'}</dd></div>
          {r && <div><dt>النسخة</dt><dd>{r.version}{r.correction_reason ? ' · تصحيح: ' + r.correction_reason : ''}</dd></div>}
        </dl>
        {r && <div className="report-badges">
          <StatusBadge tone={CONTENT_TONE[r.content_state]}>{CONTENT_LABEL[r.content_state]}</StatusBadge>
          <StatusBadge tone={SEND_TONE[r.send_state]}>{SEND_LABEL[r.send_state]}</StatusBadge>
          {r.send_state === 'failed' && r.send_error && <span className="hint">سبب فشل الإرسال: {r.send_error}. الإعادة يدوية من المشرف الأكاديمي.</span>}
        </div>}
      </Panel>
      <Panel>
        <h3>أرقام الشهر من الحصص</h3>
        <p className="hint">مسحوبة من حصص الشهر تلقائيًا — مش بتتكتب هنا.</p>
        {data?.numbers ? <dl className="report-numbers">
          <div><dt>حصص محضورة</dt><dd>{data.numbers.attendance.held}</dd></div>
          <div><dt>غياب طالب</dt><dd>{data.numbers.attendance.student_absent}</dd></div>
          <div><dt>غياب مدرس</dt><dd>{data.numbers.attendance.teacher_absent}</dd></div>
          <div><dt>ملغية</dt><dd>{data.numbers.attendance.cancelled}</dd></div>
          <div><dt>مؤجلة</dt><dd>{data.numbers.attendance.rescheduled}</dd></div>
          <div><dt>دقائق محضورة</dt><dd>{data.numbers.attendance.minutes}</dd></div>
          <div><dt>إجمالي الحصص</dt><dd>{data.numbers.metrics.lessons_total}</dd></div>
        </dl> : <p className="hint">هتظهر بعد أول حفظ للمسودة.</p>}
      </Panel>
      <Panel as="form" noValidate className="report-form" onSubmit={save}>
        <h3>محتوى التقرير</h3>
        <TextField label="الحفظ من" value={from} maxLength={80} disabled={busy || locked} reason={fieldReason} onChange={setFrom} />
        <TextField label="الحفظ لحد" value={to} maxLength={80} disabled={busy || locked} reason={fieldReason} onChange={setTo} />
        <LabelSelect label="التقييم (1–5)" value={rating} disabled={busy || locked} onChange={setRating} emptyLabel="اختار التقييم" invalid={ratingMissing} describedBy={ratingMissing ? 'report-rating-reason' : undefined} options={[1, 2, 3, 4, 5].map(n => ({key:String(n),label:String(n)}))}/>
        <CheckField ariaLabel="ختم سورة الشهر ده" label="ختم سورة الشهر ده" layout="inline" checked={surah} disabled={busy || locked} reason={fieldReason} onChange={setSurah} />
        <TextArea label="ملاحظات المدرس" rows={3} maxLength={1000} value={notes} disabled={busy || locked} onChange={setNotes} />
        <TextArea label="نقاط تحتاج دعم (إجباري للاعتماد)" rows={3} maxLength={1000} value={support} disabled={busy || locked} onChange={setSupport} />
        <TextArea label="خطة الشهر الجاي (إجباري للاعتماد)" rows={3} maxLength={1000} value={plan} disabled={busy || locked} onChange={setPlan} />
        <div className="screen-actions">
          {writer && !locked && <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || ratingMissing), ...(ratingMissing ? { reason: RATING_REASON } : {}) }} type="submit" label={<>حفظ المسودة</>} />}
          {writer && !locked && ratingMissing && <DisabledReason id="report-rating-reason">{RATING_REASON}</DisabledReason>}
          {locked && <DisabledReason id="report-locked">التقرير معتمد أو اتبعت، فمينفعش يتعدّل. التصحيح بيعمل نسخة جديدة موثّق بسبب.</DisabledReason>}
          {r && !locked && can(me, 'progressReports.approve') && <LinkButton type="button" disabled={busy || requiredMissing || !canApprove(me, r)} {...reasonAttrs(requiredMissing ? 'اكتب «نقاط تحتاج دعم» و«خطة الشهر الجاي» الأول.' : !canApprove(me, r) ? 'الاعتماد للمشرف الأكاديمي (المالك أو الأدمن)، ومش اللي كتب التقرير.' : null, 'report-approve-reason')} onClick={() => void act('POST', '/progress-reports/' + encodeURIComponent(r.id) + '/approve', { expected_updated_at: r.updated_at }, 'اتعمد.')}>اعتماد</LinkButton>}
          {r && !locked && requiredMissing && <DisabledReason id="report-required-reason">اكتب «نقاط تحتاج دعم» و«خطة الشهر الجاي» الأول.</DisabledReason>}
          {r && !locked && !canApprove(me, r) && <DisabledReason id="report-approve-reason">الاعتماد للمشرف الأكاديمي (المالك أو الأدمن)، ومش اللي كتب التقرير.</DisabledReason>}
        </div>
      </Panel>
      {r && <Panel>
        <h3>الاعتماد والإرسال</h3>
        <div className="screen-actions">
          {r.content_state === 'approved' && !r.superseded_by_id && <TextField label="سبب التصحيح" value={reason} maxLength={500} disabled={busy} reason={busy ? 'جاري الحفظ — استنى لحد ما يخلص.' : null} onChange={setReason} />}
          {r.content_state === 'approved' && !r.superseded_by_id && <LinkButton type="button" disabled={busy || !reason.trim()} {...reasonAttrs(!reason.trim() ? 'اكتب سبب التصحيح الأول عشان النسخة الجديدة تبقى موثّقة.' : null, 'report-correction-reason')} onClick={() => void act('POST', '/progress-reports/' + encodeURIComponent(r.id) + '/correct', { correction_reason: reason.trim() }, 'اتعملت نسخة مصححة (مسودة).')}>نسخة مصححة</LinkButton>}
          {r.content_state === 'approved' && !reason.trim() && <DisabledReason id="report-correction-reason">اكتب سبب التصحيح الأول عشان النسخة الجديدة تبقى موثّقة.</DisabledReason>}
          {r.content_state === 'approved' && r.send_state !== 'sent' && can(me, 'progressReports.review') && <ActionButton shape="legacy" reasonVisible={false} className="link" label="إرسال لولي الأمر" action={{ visible: true, allowed: !(busy) }} onClick={async () => { if (await confirm.ask({ title: 'إرسال التقرير لولي الأمر؟', body: <p>التقرير هيتبعت لولي أمر <NameText>{childName}</NameText> عن شهر {r.month}.</p>, confirmLabel: 'إرسال' })) void act('POST', '/progress-reports/' + encodeURIComponent(r.id) + '/send', { expected_updated_at: r.updated_at }, 'اتبعت (أو اتسجل فشل الإرسال بسببه).'); }} />}
          {!canApprove(me, r) && r.content_state === 'draft' && <p className="hint">الاعتماد عند المشرف الأكاديمي (المالك أو الأدمن)، ومش اللي كتب التقرير.</p>}
        </div>
      </Panel>}
    </>}
    {confirm.node}
    <Feedback />
  </section>;
}
