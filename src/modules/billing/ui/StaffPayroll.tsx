// م230/F4: شاشة مرتبات العاملين — قايمة، تفاصيل، اعتماد، عكس، وتسجيل صرف.
// البوابات زي السيرفر بالحرف (PR قراءة / PS اعتماد وعكس للمالك / PP صرف للمالك والأدمن).
// المحاسب بيقرأ بس: مفيش أي زرار إجراء في الشاشة، وفيه سطر بيقول مين بيعمل الإجراء.
import { Panel, ActionButton, LOCAL_ACTION, PageHeader, EmptyState, DateField, ScreenContainer, LabelSelect, FormSection } from '../../../web/ui';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import './billing.css';
import { useState } from 'react';
import { errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { ListView } from '../../../web/list/ListView';
import { cairoToday } from '../../../shared/time';
import { Result, Table } from './parts';
import { Money } from '../../../shared/ui/MoneyView';
import { voidReasons, type VoidReason } from './payroll-client';
import { canPayStaffPayroll, canSettleStaffPayroll, confirmStaffPayroll, listStaffPayroll, payStaffPayroll, staffPayrollDetail, voidStaffPayroll, type StaffPayrollDetail, type StaffPayrollRow } from './staff-payroll-client';
import { FormErrorSummary, FormNotices, TextField, useValidatedForm } from '../../../web/form';
import { staffPayrollPayFields, type StaffPayrollPayDraft } from './staff-payroll-fields';
import { usePanelHistory } from '../../../web/use-panel-history';

const statusLabel: Record<StaffPayrollRow['status'], string> = { draft: 'مسودة', confirmed: 'معتمد', cancelled: 'ملغي', voided: 'معكوس' };
export const SETTLE_OWNER_ONLY = 'اعتماد الاستحقاق وعكس الاعتماد مسموحين للمالك فقط.';
const READ_ONLY = 'القراءة فقط: اعتماد المرتبات وعكسها للمالك، وتسجيل الصرف للمالك والأدمن. كلّم المالك لو فيه استحقاق محتاج إجراء.';
const iso = (d: string) => <bdi dir="ltr">{d}</bdi>;

function Actions({ me, d, onDone }: { me: Me; d: StaffPayrollDetail; onDone: () => void }) {
  const settle = canSettleStaffPayroll(me), pay = canPayStaffPayroll(me);
  const [review, setReview] = useState<'confirm' | 'void' | null>(null), [reason, setReason] = useState<VoidReason>('correction');
  const [payDraft, setPayDraft] = useState<StaffPayrollPayDraft>(() => ({ amount: '', payment_date: cairoToday(new Date()) }));
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  // الحقول موصوفة في `staff-payroll-fields.ts`: الشاشة بتربط بس، والرسالة والفوكس من العقد.
  const payForm = useValidatedForm(staffPayrollPayFields(d), payDraft, (values) => void act(() => payStaffPayroll(me, d, values, signal()), 'اتسجّل الصرف.'));
  if (!settle && !pay) return null; // المحاسب: مفيش أزرار خالص
  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true); setNotice(null);
    try { await fn(); setNotice({ ok: true, text: done }); setReview(null); setPayDraft((p) => ({ ...p, amount: '' })); onDone(); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); }
    finally { setBusy(false); }
  }
  const signal = () => new AbortController().signal;
  return <>
    {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
    {d.status === 'draft' && <>
      {!settle && <><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(true) }} className="primary-action" {...reasonAttrs(SETTLE_OWNER_ONLY, 'staff-payroll-settle-reason')} label={<>اعتماد الاستحقاق</>} /><DisabledReason id="staff-payroll-settle-reason">{SETTLE_OWNER_ONLY}</DisabledReason></>}
      {settle && review !== 'confirm' && <ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(busy) }} label={<>مراجعة الاعتماد</>} onClick={() => setReview('confirm')} />}
      {settle && review === 'confirm' && <div className="payroll-review"><h4>تأكيد اعتماد استحقاق العامل</h4>
        <p className="hint">الاعتماد بيرحّل قيد استحقاق في دفتر الحسابات على تاريخ نهاية الفترة. مينفعش يتراجع بعد كده غير بعكس.</p>
        <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} className="primary-action" label="اعتماد الاستحقاق" action={{ visible: true, allowed: !(busy) }} onClick={() => void act(() => confirmStaffPayroll(me, d, signal()), 'اتعمد الاستحقاق واترحّل القيد.')} /><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>رجوع</>} onClick={() => setReview(null)} /></div></div>}
    </>}
    {d.status === 'confirmed' && <>
      {!settle && <><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(true) }} className="billing-secondary" {...reasonAttrs(SETTLE_OWNER_ONLY, 'staff-payroll-settle-reason')} label={<>عكس الاعتماد</>} /><DisabledReason id="staff-payroll-settle-reason">{SETTLE_OWNER_ONLY}</DisabledReason></>}
      {settle && review !== 'void' && <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>مراجعة عكس الاعتماد</>} onClick={() => setReview('void')} />}
      {settle && review === 'void' && <div className="payroll-review"><h4>تأكيد عكس اعتماد الاستحقاق</h4>
        <LabelSelect label="سبب العكس" allowEmpty={false} value={reason} disabled={busy} onChange={v => setReason(v as VoidReason)} options={voidReasons.map(([key, label]) => ({key,label}))}/>
        <p className="hint">العكس مسموح لاستحقاق لسه عليه صرف صفر. لو فيه صرف مسجّل، اعكس الصرف الأول.</p>
        <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} className="primary-action" label="عكس الاعتماد" action={{ visible: true, allowed: !(busy || !reason) }} onClick={() => void act(() => voidStaffPayroll(me, d, reason, signal()), 'اتعمل عكس الاعتماد.')} /><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>رجوع</>} onClick={() => setReview(null)} /></div></div>}
      {pay && d.outstanding > 0 && <Panel as="form" variant="billing" onSubmit={payForm.onSubmit}>
        <FormErrorSummary {...payForm.summary} />
        <FormSection disabled={busy} legend="تسجيل صرف">
          <div className="billing-fields">
            <TextField label="المبلغ" dir="ltr" inputMode="decimal" value={payDraft.amount} disabled={busy} reason={busy?'جاري التسجيل — استنى لحد ما يخلص.':null} onChange={(v) => setPayDraft((p) => ({ ...p, amount: v }))} {...payForm.field('amount')} />
            <DateField label="تاريخ الصرف" value={payDraft.payment_date} onChange={(v) => setPayDraft((p) => ({ ...p, payment_date: v }))} {...payForm.field('payment_date')} />
          </div>
          <p className="hint">المتبقي: <Money amount={d.outstanding} currency={d.currency} /></p>
          <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" className="primary-action" label={<>تسجيل الصرف</>} />
        </FormSection></Panel>}
      {pay && d.outstanding === 0 && <p className="hint">الاستحقاق مصروف بالكامل.</p>}
    </>}
  </>;
}

function DetailPanel({ me, id, onClose }: { me: Me; id: string; onClose: () => void }) {
  const res = useResource('staff-payroll-detail:' + me.user.id + ':' + id, (s) => staffPayrollDetail(me, id, s));
  return <Panel variant="billing" aria-label="تفاصيل استحقاق العامل">
    <Result resource={res.resource} reload={res.reload}>{(d) => <>
      <dl className="payroll-facts staff-payroll-facts">
        <div><dt>العامل</dt><dd>{d.member_label ?? d.staff_member_id}</dd></div>
        <div><dt>القسم</dt><dd>{d.department_label ?? d.department_code}</dd></div>
        <div><dt>الفترة</dt><dd>{iso(d.period_start)} ← {iso(d.period_end)}</dd></div>
        <div><dt>المبلغ</dt><dd><Money amount={d.amount} currency={d.currency} /></dd></div>
        <div><dt>الحالة</dt><dd>{statusLabel[d.status]}</dd></div>
        <div><dt>المصروف</dt><dd><Money amount={d.paid_amount} currency={d.currency} /></dd></div>
        <div><dt>المتبقي</dt><dd><Money amount={d.outstanding} currency={d.currency} /></dd></div>
      </dl>
      {d.payments.length > 0 && <ListView label="دفعات الاستحقاق" rows={d.payments} rowKey={p=>p.payment_id} tableLayout="plain" tableAdapter={Table} columns={[
        {key:'date',label:'التاريخ',headerScope:'col',render:p=><>{iso(p.payment_date)}</>},
        {key:'amount',label:'المبلغ',headerScope:'col',render:p=><><Money amount={p.amount} currency={p.currency} /></>}
      ]}/>}
      <Actions me={me} d={d} onDone={res.reload} />
    </>}</Result>
    <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>رجوع للقايمة</>} onClick={onClose} /></div>
  </Panel>;
}

export function StaffPayroll({ me }: { me: Me }) {
  const list = useResource('staff-payroll:' + me.user.id, (s) => listStaffPayroll(me, s));
  // 8 ديسمبر 2026: بانل التفاصيل بيدخل الهيستوري، والرجوع بيرجّع للقايمة.
  const detail = usePanelHistory<string>();
  const actions = canSettleStaffPayroll(me) || canPayStaffPayroll(me);
  return <ScreenContainer className="billing-screen" width="reading">
    <PageHeader><p className="billing-intro">استحقاق كل عامل بالفترة وحالته والمصروف والمتبقي. الاعتماد والعكس للمالك، وتسجيل الصرف للمالك والأدمن.</p></PageHeader>
    {!actions && <p className="hint" role="note">{READ_ONLY}</p>}
    {detail.open ? <DetailPanel me={me} id={detail.open} onClose={() => detail.closePanel()} /> : <Result resource={list.resource} reload={list.reload}>{(p) => p.rows.length === 0 ? <EmptyState message="مفيش استحقاقات مرتبات عاملين مسجّلة." /> : <ListView label="مرتبات العاملين" rows={p.rows} rowKey={r=>r.payroll_id} tableLayout="plain" primaryColumns={['member','amount','actions']} tableAdapter={Table} columns={[
        {key:'member',label:'العامل',headerScope:'col',render:r=><>{r.member_label ?? r.staff_member_id}</>},
        {key:'department',label:'القسم',headerScope:'col',render:r=><>{r.department_label ?? r.department_code}</>},
        {key:'period',label:'الفترة',headerScope:'col',render:r=><>{iso(r.period_start)} ← {iso(r.period_end)}</>},
        {key:'amount',label:'المبلغ',headerScope:'col',render:r=><><Money amount={r.amount} currency={r.currency} /></>},
        {key:'status',label:'الحالة',headerScope:'col',render:r=><>{statusLabel[r.status]}</>},
        {key:'actions',label:'إجراءات',headerScope:'col',render:r=><><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" ariaLabel={'فتح تفاصيل استحقاق ' + (r.member_label ?? r.staff_member_id)} label={<>التفاصيل</>} onClick={() => detail.openPanel(r.payroll_id)} /></>}
      ]}/>}</Result>}
  </ScreenContainer>;
}
