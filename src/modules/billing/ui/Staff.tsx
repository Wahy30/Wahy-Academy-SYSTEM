import { Panel } from '../../../web/ui/Panel';
import './billing.css';
import { useEffect, useRef, useState } from 'react';
import { errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { PageHeader, EmptyState } from '../../../web/ui/components';
import { ListView } from '../../../web/list/ListView';
import { ActionButton, LinkButton, AddButton } from '../../../web/ui/actions';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { browserSearchKey } from '../../../shared/search';
import { Result, Table } from './parts';
import { formatDate } from '../../../web/format';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { createStaffMember, loadDepartments, loadStaff, reviseStaffMember, type StaffMemberBody, type StaffMemberView } from './staff-client';
import { DateField } from '../../../web/ui/components';
import { ScreenContainer } from '../../../web/ui/ViewContainer';
import { useConfirm } from '../../../web/ui/dialog';
import { usePanelHistory } from '../../../web/use-panel-history';
import { FormNotices, CheckField } from '../../../web/form';
import { TextField } from '../../../web/form';
import { LabelSelect } from '../../../web/ui/components';

type Draft = { name: string; job: string; phone: string; hire: string; active: boolean };
const empty: Draft = { name: '', job: '', phone: '', hire: '', active: true };
const draftOf = (m?: StaffMemberView): Draft => m ? { name: m.display_label ?? '', job: m.job_title ?? '', phone: m.phone ?? '', hire: m.hire_date ?? '', active: m.active === 1 } : empty;
const HIRE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_RE = /^\+?[0-9][0-9 +()-]{4,30}$/;

export function StaffForm({ title, member, canEdit, busy, onSave, onCancel, onDirtyChange }: { title: string; member?: StaffMemberView; canEdit: boolean; busy: boolean; onSave: (body: Omit<StaffMemberBody, 'department_code'>) => void; onCancel?: () => void; onDirtyChange?: (dirty: boolean) => void }) {
  const linked = !!member && (member.user_id !== null || member.teacher_id !== null);
  const [d, setD] = useState<Draft>(() => draftOf(member));
  // 8 ديسمبر 2026: الفورم بيقول للشاشة لو فيه تعديل مش محفوظ، عشان الرجوع يسأل قبل ما يضيّعه.
  useEffect(() => { onDirtyChange?.(JSON.stringify(d) !== JSON.stringify(draftOf(member))); }, [d, member, onDirtyChange]);
  const formRef = useRef<HTMLFormElement | null>(null);
  // أول شرط ناقص بس، بسبب واحد وخطوة واحدة. كل الموانع هنا بيانات → الزرار شغال والضغط بيودّي على الخانة.
  const reason = !linked && !d.name.trim() ? 'اكتب اسم العامل.' : d.phone.trim() && !PHONE_RE.test(d.phone.trim()) ? 'التليفون مش بالشكل الصح. اكتب أرقام، وممكن + ومسافات.' : d.hire.trim() && !HIRE_RE.test(d.hire.trim()) ? 'تاريخ التعيين لازم يكون بالشكل 2026-01-31.' : null;
  function focusMissing() {
    const root = formRef.current; if (!root) return;
    const emptyEl = [...root.querySelectorAll<HTMLInputElement>('input')].find((el) => !el.disabled && !el.value);
    (emptyEl ?? root.querySelector<HTMLElement>('input'))?.focus();
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (reason) { focusMissing(); return; }
    onSave({ display_label: linked ? undefined : d.name.trim(), job_title: d.job.trim() || null, phone: d.phone.trim() || null, hire_date: d.hire.trim() || null, active: d.active ? 1 : 0 });
  }
  return <Panel as="form" variant="billing" ref={formRef} noValidate className="billing-form" onSubmit={submit}>
    <fieldset disabled={!canEdit || busy}><legend>{title}</legend>
      <div className="billing-fields">
        <TextField label="اسم العامل" value={d.name} disabled={linked} maxLength={120} onChange={(v) => setD((s) => ({ ...s, name: v }))} />
        <TextField label="الوظيفة" value={d.job} maxLength={80} onChange={(v) => setD((s) => ({ ...s, job: v }))} />
        <TextField label="التليفون" dir="ltr" value={d.phone} maxLength={32} onChange={(v) => setD((s) => ({ ...s, phone: v }))} />
        <DateField label="تاريخ التعيين" value={d.hire} onChange={(v) => setD((s) => ({ ...s, hire: v }))} />
        <CheckField ariaLabel="شغال" checked={d.active} onChange={(v) => setD((s) => ({ ...s, active: v }))} label="شغال" />
      </div>
      {reason && <DisabledReason id="staff-reason">{reason}</DisabledReason>}
      <div className="billing-form-footer">
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!canEdit || busy) }} type="submit" {...reasonAttrs(reason, 'staff-reason')} label={<>{member ? 'حفظ التعديل' : 'إضافة العامل'}</>} />
        {onCancel && <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>إلغاء</>} onClick={onCancel} />}
      </div>
    </fieldset>
  </Panel>;
}

export function Staff({ me, onOpenPayroll }: { me: Me; onOpenPayroll?: () => void }) {
  const departments = useResource('staff-departments:' + me.user.id, (s) => loadDepartments(me, s));
  const [department, setDepartment] = useState(''), [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  // 8 ديسمبر 2026: فورم العامل (إضافة أو تعديل) بيدخل الهيستوري — الرجوع بيقفله ويفضل على القايمة،
  // ولو فيه تعديل مش محفوظ بيسأل قبل ما يضيّعه. حالة واحدة: 'new' أو معرّف العامل.
  const [formDirty, setFormDirty] = useState(false);
  const { ask, node: dialogNode } = useConfirm();
  const form = usePanelHistory<string>(() => setFormDirty(false), { isDirty: () => formDirty, onBlocked: () => { void askDiscard(); } });
  const adding = form.open === 'new', editing = form.open !== null && form.open !== 'new' ? form.open : null;
  async function askDiscard() { if (await ask({ title: 'فيه تعديل مش محفوظ', body: 'لو رجعت دلوقتي، اللي كتبته في بطاقة العامل هيتلغي.', confirmLabel: 'سيب التعديل' })) form.closePanel(); }
  const list = departments.resource.status === 'ready' && (department || departments.resource.data[0]?.code) ? (department || departments.resource.data[0]!.code) : '';
  const staff = useResource(list ? 'staff:' + me.user.id + ':' + list : null, (s) => loadStaff(me, list, s));
  const canEdit = me.user.role === 'owner' || me.user.role === 'admin';
  // حاوية واحدة لكل الشاشات (قرار أحمد 8 ديسمبر 2026): القسم والبحث وزر الإضافة في شريط التحكم،
  // مش عناصر مبعترة في نص الصفحة.
  const [query, setQuery] = useState('');
  const depts = departments.resource.status === 'ready' ? departments.resource.data : null;
  useToolbar({
    actions: canEdit && !adding ? <AddButton noun="عامل" busy={busy} onClick={() => form.openPanel('new')} /> : undefined,
    search: { label: 'بحث باسم العامل أو الوظيفة أو التليفون', value: query, onChange: setQuery, placeholder: 'اسم أو وظيفة أو رقم' },
    filters: depts ? <LabelSelect label="القسم" allowEmpty={false} value={list} onChange={v => { setDepartment(v); if (form.open !== null && form.open !== 'new') form.closePanel(); }} options={depts.map((x) => ({key:x.code,label:x.label_ar}))}/> : null,
  }, JSON.stringify([query, list, canEdit, adding, busy, depts?.length ?? 0]));
  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true); setNotice(null);
    try { await fn(); setNotice({ ok: true, text: done }); form.closePanel(); setFormDirty(false); staff.reload(); } catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  }
  return <ScreenContainer className="billing-screen" width="reading">
    {dialogNode}
    <PageHeader><p className="billing-intro">بطاقة كل عامل: القسم والوظيفة والتليفون وتاريخ التعيين والحالة. المرتب بيتسجل في {onOpenPayroll ? <LinkButton type="button" onClick={onOpenPayroll}>مرتبات العاملين</LinkButton> : 'مرتبات العاملين'}، مش هنا.</p></PageHeader>
    {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
    <Result resource={departments.resource} reload={departments.reload}>{(depts) => <>
      {/* QA 5 ديسمبر: تغيير القسم مبيقفلش فورم الإضافة — الفورم كان بيختفي أول ما تختار القسم */}
      {!canEdit && <p className="hint">تعديل بطاقات العاملين للمالك والأدمن بس. كلّم المالك لو فيه بيانات ناقصة.</p>}
      {canEdit && adding && <StaffForm title="عامل جديد" canEdit={canEdit} busy={busy} onCancel={() => form.closePanel()} onDirtyChange={setFormDirty} onSave={(body) => void act(() => createStaffMember(me, { department_code: list, ...body }), 'اتضافت بطاقة العامل.')} />}
      <Result resource={staff.resource} reload={staff.reload}>{(rows) => { const needle = browserSearchKey(query); const shown = needle === '' ? rows : rows.filter((m) => browserSearchKey((m.display_label ?? '') + ' ' + (m.job_title ?? '') + ' ' + (m.phone ?? '')).includes(needle)); return shown.length === 0 ? <EmptyState message={needle === '' ? 'مفيش عاملين في القسم ده.' : 'مفيش عامل مطابق للبحث في القسم ده.'} /> : <ListView label="العاملين" rows={shown} rowKey={m=>m.id} tableLayout="plain" tableAdapter={Table} columns={[
        {key:'name',label:'الاسم',headerScope:'col',render:m=><>{m.anonymized_at ? 'مخفي بطلب صاحبه' : m.display_label ?? 'مش متاح'}</>},
        {key:'job',label:'الوظيفة',headerScope:'col',render:m=><>{m.job_title ?? 'مش متاح'}</>},
        {key:'phone',label:'التليفون',headerScope:'col',dir:'ltr',render:m=><>{m.phone ?? 'مش متاح'}</>},
        {key:'hire',label:'تاريخ التعيين',headerScope:'col',render:m=><>{m.hire_date ? formatDate(m.hire_date) : 'مش متاح'}</>},
        {key:'status',label:'الحالة',headerScope:'col',render:m=><>{m.active === 1 ? 'شغال' : 'موقوف'}</>},
        {key:'action',label:'إجراءات',headerScope:'col',render:m=><>{canEdit && !m.anonymized_at ? <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>{editing === m.id ? 'إغلاق' : 'تعديل'}</>} onClick={() => { if (editing === m.id) form.closePanel(); else form.openPanel(m.id); }} /> : null}</>}
      ]}/>; }}</Result>
      {canEdit && editing && (() => { const m = staff.resource.status === 'ready' ? staff.resource.data.find((x) => x.id === editing) : undefined; return m ? <StaffForm key={m.id} title={'تعديل بطاقة ' + (m.display_label ?? '')} member={m} canEdit={canEdit} busy={busy} onCancel={() => form.closePanel()} onDirtyChange={setFormDirty} onSave={(body) => void act(() => reviseStaffMember(me, m.id, m.version, body), 'اتحفظت بطاقة العامل.')} /> : null; })()}
    </>}</Result>
  </ScreenContainer>;
}
