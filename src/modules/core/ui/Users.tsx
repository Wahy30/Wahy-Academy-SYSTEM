import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, errorText, HttpError, isStaleConflict, ROLE_LABELS, type Role } from '../../../web/api';
import { formatInstant } from '../../../web/format';
import { userLabel } from '../../../web/labels';
import { ActionButton, Dialog, EmptyState, ErrorState, LabelSelect, LOCAL_ACTION, NameText, PageHeader, StatusBadge, useConfirm } from '../../../web/ui';
import { FilterSelect, filterFacets } from '../../../web/control-panel/FilterControls';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { ListView } from '../../../web/list/ListView';
import { RowMenu } from '../../../web/list/RowMenu';
import { TextField } from '../../../web/form/TextField';
import { usePanelHistory } from '../../../web/use-panel-history';

interface User {
  id: string;
  name: string;
  username: string;
  email: string | null;
  role: Role;
  active: boolean;
  totp_enabled: boolean;
  mfa_required: boolean;
  mfa_exempt?: boolean;
  last_login_at: string | null;
  updated_at: string;
}
const ROLES = Object.keys(ROLE_LABELS) as Role[];
// صيغة اللحظة على الدالة المشتركة (formatInstant) — قاعدة ٨ ديسمبر: الشاشة «٨ ديسمبر ٢٠٢٦»، والتصدير ISO.
const fmt = (iso: string | null) => (iso ? formatInstant(iso) : 'لسه ما دخلش');
const EMAIL_ERRORS: Record<string, string> = { 'email required': 'الإيميل مطلوب. ضيف إيميل الموظف (بيستخدمه في استعادة كلمة السر).', 'enter a valid email': 'اكتب إيميل صحيح.', 'username already taken': 'اسم المستخدم ده متاخد قبل كده. اختار اسم تاني.' };
// ٨ ديسمبر ٢٠٢٦ (QA): منع إيقاف مدرس عليه حصص/اشتراكات جاية بيرجع ٤٠٩ بسبب منظم وأعداد في `counts`.
// النص هنا بيقول السبب وخطوة الإصلاح؛ الأعداد المتأثرة بتتضاف من الطبقة المشتركة (`countsText`) فمفيش رقم مكتوب بإيد.
const GUARD_ERRORS: Record<string, string> = {
  ...EMAIL_ERRORS,
  teacher_unavailable: 'مينفعش نقفل حساب المدرس ده أو نغيّر دوره وفيه حصص أو اشتراكات جاية متأثرة. علّق ملف المدرس مؤقتًا من شاشة المدرسين أو انقل الحصص لمدرس تاني، وبعدها كرّر العملية.',
};

/** رسالة الخادم بتتوجه للخانة المسؤولة عنها، عشان الخطأ يظهر جنبها مش فوق الجدول. */
function fieldForError(e: unknown, shown: string): 'name' | 'username' | 'email' | 'password' {
  // E-5: السيرفر بقى يبعت اسم الخانة مع أي سبب (مش field_* بس) — اسم الخانة من السيرفر بيسبق التخمين من النص.
  const fromServer = e instanceof HttpError ? e.field : undefined;
  if (fromServer === 'name' || fromServer === 'username' || fromServer === 'email' || fromServer === 'password') return fromServer;
  const raw = [shown, e instanceof HttpError ? String(e.code ?? '') : '', e instanceof HttpError ? (e.businessText ?? '') : ''].join(' ');
  if (/username|اسم المستخدم/i.test(raw)) return 'username';
  if (/email|mail|الإيميل|البريد/i.test(raw)) return 'email';
  if (/password|كلمة السر|كلمة سر/i.test(raw)) return 'password';
  return 'name';
}

/** شاشة المستخدمين — المالك بس (users.manage). الـ API هو اللي بيمنع، مش الواجهة. */
export function Users({ meId }: { meId: string }) {
  const [users, setUsers] = useState<User[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', username: '', email: '', role: 'sales' as Role, password: '' });
  const [emailDraft, setEmailDraft] = useState<{ id: string; value: string } | null>(null);
  // عيب 8 ديسمبر 2026 (قياس QA): المحرر الـinline وقايمة «⋯» كانوا state محلي، فأول رجوع كان بيطلع
  // الموظف من الشاشة لـ#/lessons. دلوقتي كل عنصر مؤقت بيدخل مدخل هيستوري بنفس الرابط (آلية البانلات
  // الموجودة)، فالرجوع بيقفله والموظف بيفضل مكانه — ومن غير مدخل زيادة لكل فتحة.
  const roleEdit = usePanelHistory<string>();
  const emailEdit = usePanelHistory<string>(() => setEmailDraft(null));
  const rowMenu = usePanelHistory<string>();
  // تأكيد داخل الشاشة بدل window.confirm (مرحلة D): الاسم بيتقرا في الحوار، والرجوع مالوش أثر.
  const { ask, node: confirmNode } = useConfirm();
  // 7 ديسمبر 2026 (موجة ١): شريط تحكم حقيقي — بحث بالاسم/اسم المستخدم/الإيميل، وفلتر دور وفلتر حالة.
  // الـAPI بيرجّع كل المستخدمين (مفيش ترقيم على السيرفر)، فالشريط بيفلتر القائمة الكاملة — مفيش ترقيم وهمي.
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [stateFilter, setStateFilter] = useState('');

  const [patching, setPatching] = useState(false), [needsReload, setNeedsReload] = useState(false);
  const patchLock = useRef(false);
  const conflictMessage = 'اتغيّر من حد تاني، حدّثنا القائمة، راجع وجرّب تاني';
  const load = () => api<{ users: User[] }>('GET', '/users').then((r) => { setUsers(r.users); setNeedsReload(false); return true; }, (e) => { setMsg(errorText(e)); return false; });
  useEffect(() => void load(), []);
  const filtered = users.filter((u) => {
    const needle = q.trim().toLowerCase();
    const hit = !needle || [u.name, u.username, u.email ?? ''].some((v) => v.toLowerCase().includes(needle));
    return hit && (!roleFilter || u.role === roleFilter) && (!stateFilter || (stateFilter === 'active') === u.active);
  });

  const act = async (fn: () => Promise<unknown>, ok: string, reloadOnConflict = false): Promise<{ ok: boolean; error?: unknown }> => {
    setMsg(null);
    try {
      await fn();
      setMsg(ok);
      await load();
      return { ok: true };
    } catch (e) {
      // decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
      // تعارض النسخة بس هو اللي بيعمل إعادة تحميل؛ منع قاعدة عمل (٤٠٩ بسبب منظم) بيظهر نصه زي ما هو.
      if (reloadOnConflict && isStaleConflict(e)) {
        setNeedsReload(true);
        if (await load()) setMsg(conflictMessage);
      } else setMsg(errorText(e));
      return { ok: false, error: e };
    }
  };

  // QA 4 Dec 2026: خطأ الفورم كان بيظهر فوق الجدول (بعيد جدًا) بلون أزرق، والخانات بتتمسح.
  // بقى رسالة حمرا تحت الخانة الغلط نفسها + تركيز عليها + القيم اللي كتبها فاضلة.
  const [createError, setCreateError] = useState<{ field: 'name' | 'username' | 'email' | 'password'; text: string } | null>(null);
  const fieldRefs = { name: useRef<HTMLInputElement>(null), username: useRef<HTMLInputElement>(null), email: useRef<HTMLInputElement>(null), password: useRef<HTMLInputElement>(null) };
  const failField = (field: 'name' | 'username' | 'email' | 'password', text: string) => {
    setCreateError({ field, text });
    const el = fieldRefs[field].current;
    el?.scrollIntoView?.({ block: 'center' });
    el?.focus?.();
  };
  const fieldError = (field: 'name' | 'username' | 'email' | 'password') =>
    createError?.field === field ? <span className="field-error" role="alert">{createError.text}</span> : null;
  const invalid = (field: 'name' | 'username' | 'email' | 'password') => (createError?.field === field ? true : undefined);

  const [creating, setCreating] = useState(false);
  const createLock = useRef(false); // قفل متزامن (ref) — الـ state لوحدها مبتلحقش قبل أول render
  async function create(e: FormEvent) {
    e.preventDefault();
    if (createLock.current) return;
    // تحقق عندنا الأول: رسالة تحت الخانة من غير رحلة للخادم.
    if (!form.name.trim()) return failField('name', 'الاسم مطلوب.');
    if (!form.username.trim()) return failField('username', 'اسم المستخدم مطلوب.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) return failField('email', 'اكتب إيميل صحيح، زي name@example.com.');
    if (form.password.length < 10) return failField('password', 'كلمة السر المؤقتة ١٠ حروف على الأقل.');
    setCreateError(null);
    createLock.current = true;
    setCreating(true);
    try {
      const r = await act(() => api('POST', '/users', form, undefined, EMAIL_ERRORS), 'اتعمل المستخدم.');
      if (r.ok) setForm({ name: '', username: '', email: '', role: 'sales', password: '' }); // بتتمسح بس لما تنجح
      // الخادم هو الحكم في الاسم المتكرر والإيميل: بنربط رسالته بالخانة الصح.
      else failField(fieldForError(r.error, errorText(r.error)), errorText(r.error));
    } finally {
      createLock.current = false;
      setCreating(false);
    }
  }

  const withPatchLock = async (fn: () => Promise<unknown>) => {
    if (patchLock.current) return;
    patchLock.current = true; setPatching(true);
    try { await fn(); } finally { patchLock.current = false; setPatching(false); }
  };
  // تعديل واحد على مستخدم: الخطأ بيطلع زي ما هو، وتعارض النسخة بس هو اللي بيعمل إعادة تحميل.
  const patchNow = async (u: User, body: Partial<User>) => {
    try {
      await api('PATCH', `/users/${u.id}`, { ...body, expected_updated_at: u.updated_at }, undefined, GUARD_ERRORS);
    } catch (e) {
      if (isStaleConflict(e)) { setNeedsReload(true); await load(); }
      throw e;
    }
  };
  const patch = async (u: User, body: Partial<User>) => {
    if (needsReload) return;
    // تأكيد صريح بالاسم قبل تعطيل حساب — التعطيل بيقفل الجلسات فورًا.
    // الحوار بيفضل مفتوح لحد ما السيرفر يرد: لو المنع رفض الإيقاف، السبب والأعداد المتأثرة بيظهروا جواه.
    if (body.active === false && u.active) {
      setMsg(null);
      const done = await ask({
        title: `إيقاف حساب ${userLabel(u)}`,
        body: `${ROLE_LABELS[u.role]} · هيتقفل فورًا وكل جلساته هتتنهي.`,
        confirmLabel: 'إيقاف الحساب',
        run: () => withPatchLock(() => patchNow(u, body)),
        // السبب من سطح الحالة المسجّل: كود مسجّل + تفصيل السيرفر (فيه الأعداد المتأثرة).
        renderFailure: (f) => <ErrorState code={f.code} detail={f.detail} />,
      });
      if (done) { setMsg('اتحفظ.'); await load(); }
      return;
    }
    return withPatchLock(() => act(() => patchNow(u, body), 'اتحفظ.'));
  };
  const saveEmail = (u: User) => {
    if (!emailDraft || emailDraft.id !== u.id) return;
    return withPatchLock(() => act(async () => { await api('PATCH', `/users/${u.id}`, { email: emailDraft.value, expected_updated_at: u.updated_at }, undefined, EMAIL_ERRORS); setEmailDraft(null); emailEdit.closePanel(); }, 'اتحفظ الإيميل.', true));
  };
  const reloadAfterConflict = () => withPatchLock(async () => { if (await load()) setMsg(conflictMessage); });
  const [issuedCode, setIssuedCode] = useState<{ name: string; code: string; expires_at: string } | null>(null);
  const resetPw = (u: User) => {
    // كود استعادة مرة واحدة بيوصل للشخص نفسه — الإدارة مبتحطش كلمة سر لحد (تشديد أمني، بند الاستعادة 1)
    void (async () => {
      if (!(await ask({ title: `إصدار كود استعادة لـ ${userLabel(u)}`, body: 'الكود هيظهر مرة واحدة بس، وصالح لمدة 30 دقيقة، وكل إصدار بيرفع تنبيه.', confirmLabel: 'إصدار الكود' }))) return;
      await act(async () => {
        const r = await api<{ code: string; expires_at: string }>('POST', `/users/${u.id}/password-reset-code`);
        setIssuedCode({ name: userLabel(u), code: r.code, expires_at: r.expires_at });
      }, 'اتصدر الكود. سلّمه للشخص نفسه.');
    })();
  };
  const reset2fa = (u: User) => {
    void (async () => {
      if (!(await ask({ title: `إلغاء التحقق بخطوتين لـ ${userLabel(u)}`, body: 'هيحتاج يفعله تاني.', confirmLabel: 'إلغاء التحقق' }))) return;
      await act(() => api('POST', `/users/${u.id}/2fa/reset`), 'اتلغى.');
    })();
  };

  useToolbar({
    search: { label: 'بحث في المستخدمين', value: q, onChange: setQ, placeholder: 'الاسم أو اسم المستخدم أو الإيميل' },
    filters: <>
      <FilterSelect label="الدور" value={roleFilter} allLabel="الكل" options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} onChange={setRoleFilter} />
      <FilterSelect label="الحالة" value={stateFilter} allLabel="الكل" options={[{ value: 'active', label: 'نشط' }, { value: 'stopped', label: 'موقوف' }]} onChange={setStateFilter} />
      {(roleFilter || stateFilter) && <ActionButton action={LOCAL_ACTION} tone="utility" label="مسح الفلاتر" onClick={() => { setRoleFilter(''); setStateFilter(''); }} />}
    </>,
    facets: filterFacets([
      { id: 'role', label: 'الدور', value: roleFilter, defaultValue: '', display: roleFilter ? ROLE_LABELS[roleFilter as Role] : undefined, onRemove: () => setRoleFilter('') },
      { id: 'state', label: 'الحالة', value: stateFilter, defaultValue: '', display: stateFilter === 'active' ? 'نشط' : 'موقوف', onRemove: () => setStateFilter('') },
    ]),
  }, JSON.stringify([q, roleFilter, stateFilter, users.length]));

  // محرر الدور بقى حوار (`Dialog` المشترك) بدل `<select>` جوه خلية الجدول — نفس السلوك بالحرف:
  // الفتحة مدخل هيستوري واحد، والاختيار بيتطبق فورًا والقفل بعدها. الشكل بس اللي اتغيّر.
  const roleEditUser = roleEdit.open ? users.find((u) => u.id === roleEdit.open && u.id !== meId) ?? null : null;
  return (
    <section>
      <PageHeader>{'حساب لكل فرد، ومفيش حساب مشترك. التحقق بخطوتين إجباري للمالك والإدارة والمحاسب.'}</PageHeader>
      {msg && <p className="note" role="status">{msg}</p>}
      {issuedCode && (
        <div className="invoice-state" role="alert">
          <p><strong>كود الاستعادة لـ {issuedCode.name} (بيظهر مرة واحدة بس، فانسخه وسلّمه للشخص نفسه دلوقتي):</strong></p>
          <p><code className="secret" dir="ltr">{issuedCode.code}</code> <ActionButton action={LOCAL_ACTION} tone="utility" label="نسخ" onClick={() => void navigator.clipboard?.writeText(issuedCode.code)} /></p>
          <p className="hint">صالح لحد {formatInstant(issuedCode.expires_at)}، وصاحبه بيختار كلمة سر جديدة بنفسه من شاشة الدخول، وكلمة سره القديمة بتموت أول ما يسترده. لو الحساب عليه تحقق بخطوتين هيطلب كود التطبيق كمان.</p>
          <ActionButton action={LOCAL_ACTION} tone="utility" label="تمام، اخفي الكود" onClick={() => setIssuedCode(null)} />
        </div>
      )}
      {needsReload && <ActionButton action={{ visible: true, allowed: !patching, reason: 'فيه تحديث شغال، استنى لما يخلص.' }} busy={patching} label="تحديث البيانات" onClick={() => void reloadAfterConflict()} />}
      <div className="users-table"><ListView label="المستخدمين" rows={filtered} rowKey={u=>u.id} empty={<EmptyState message="مفيش مستخدمين على الفلتر ده. جرّب تغيّر الفلتر."/>} tableRowClassName={u=>u.active?'':'muted'} columns={[
        {key:'name',label:'الاسم',render:u=><><NameText>{u.name}</NameText> <span className="hint lv-inline-note" dir="ltr">· {u.username}</span></>},
        {key:'email',label:'الإيميل',cellClassName:'cell-wrap',dir:'ltr',render:u=><>{u.email ?? ''}{!u.email && (emailEdit.open === u.id && emailDraft?.id === u.id ? (
                <div>
                  <TextField ariaLabel={`إيميل ${userLabel(u)}`} placeholder="الإيميل" dir="ltr" value={emailDraft.value} onChange={(v) => setEmailDraft({ id: u.id, value: v })} />
                  <ActionButton action={{ visible: true, allowed: !(patching || needsReload), reason: 'فيه تحديث شغال، استنى لما يخلص.' }} busy={patching} tone="utility" label="حفظ" onClick={() => void saveEmail(u)} />
                  <ActionButton action={LOCAL_ACTION} tone="utility" label="إلغاء" onClick={() => { setEmailDraft(null); emailEdit.closePanel(); }} />
                </div>
              ) : (
                <span><ActionButton action={LOCAL_ACTION} tone="utility" label="ضيف الإيميل" onClick={() => { setEmailDraft({ id: u.id, value: '' }); emailEdit.openPanel(u.id); }} /><span className="hint">مطلوب لاستعادة كلمة السر</span></span>
              ))}</>},
        {key:'role',label:'الدور',headerClassName:'lv-sticky-end',cellClassName:'lv-sticky-end',render:u=><>
                {ROLE_LABELS[u.role]}{' '}
                {u.id !== meId && <ActionButton action={{ visible: true, allowed: !(patching || needsReload), reason: 'فيه تحديث شغال، استنى لما يخلص.' }} busy={patching} tone="utility" className="row-link" label="تغيير" onClick={() => roleEdit.openPanel(u.id)} />}
              </>},
        {key:'mfa',label:'التحقق بخطوتين',render:u=><>{u.totp_enabled ? 'مفعّل' : u.mfa_exempt ? 'معفى على الستيدج' : u.mfa_required ? 'مطلوب أول دخول' : 'مش مفعّل'}</>},
        {key:'status',label:'الحالة',cellClassName:'cell-nowrap',render:u=><StatusBadge tone={u.active ? 'success' : 'danger'}>{u.active ? 'نشط' : 'موقوف'}</StatusBadge>},
        {key:'actions',label:'إجراءات',width:'var(--lv-actions-w)',headerClassName:'cell-actions',cellClassName:'cell-actions',render:u=><>
                <RowMenu open={rowMenu.open === u.id} onOpenChange={(next) => (next ? rowMenu.openPanel(u.id) : rowMenu.closePanel())} label={`إجراءات ${userLabel(u)}`} rowKey={u.id}>
                    <span className="hint row-menu-note">آخر دخول: {fmt(u.last_login_at)}</span>
                    <ActionButton action={{ visible: true, allowed: !(u.id === meId || patching || needsReload), reason: u.id === meId ? 'مش ممكن تغيّر حالة حسابك بنفسك.' : 'فيه تحديث شغال، استنى لما يخلص.' }} tone={u.active ? 'danger' : 'secondary'} busy={patching} label={u.active ? 'إيقاف الحساب' : 'تفعيل الحساب'} onClick={() => void patch(u, { active: !u.active })} />
                    <ActionButton action={LOCAL_ACTION} tone="utility" label="كود استعادة" onClick={() => resetPw(u)} />
                    {u.totp_enabled && <ActionButton action={LOCAL_ACTION} tone="utility" label="إلغاء التحقق بخطوتين" onClick={() => reset2fa(u)} />}
                </RowMenu>
              </>}
      ]}/></div>

      <form noValidate className="inline-form" onSubmit={create}>
        <h3>مستخدم جديد</h3>
        {/* proposed by engineer, ChatGPT and Gemini; owners have NOT seen it */}
        <TextField label="الاسم" inputRef={fieldRefs.name} placeholder="الاسم" invalid={invalid('name')} error={fieldError('name')} value={form.name} onChange={(v) => setForm({ ...form, name: v })} required />
        <TextField label="اسم المستخدم" inputRef={fieldRefs.username} placeholder="اسم المستخدم" dir="ltr" invalid={invalid('username')} error={fieldError('username')} value={form.username} onChange={(v) => setForm({ ...form, username: v })} required />
        <TextField label="الإيميل" inputRef={fieldRefs.email} type="email" placeholder="الإيميل" dir="ltr" invalid={invalid('email')} error={fieldError('email')} value={form.email} onChange={(v) => setForm({ ...form, email: v })} required />
        <LabelSelect label="الدور" ariaLabel="دور المستخدم الجديد" allowEmpty={false} value={form.role} options={ROLES.map((r) => ({ key: r, label: ROLE_LABELS[r] }))} onChange={(v) => setForm({ ...form, role: v as Role })} />
        <TextField label="كلمة سر مؤقتة" inputRef={fieldRefs.password} type="password" placeholder="كلمة سر مؤقتة" dir="ltr" autoComplete="new-password" minLength={10} invalid={invalid('password')} error={fieldError('password')} value={form.password} onChange={(v) => setForm({ ...form, password: v })} required />
        <ActionButton type="submit" shape="legacy" disabled={creating} label="إضافة" />
      </form>
      {roleEditUser && (
        <Dialog title={`دور ${userLabel(roleEditUser)}`} onClose={() => roleEdit.closePanel()} busy={patching || needsReload}>
          <LabelSelect autoFocus label="الدور الجديد" ariaLabel={`دور المستخدم: ${roleEditUser.name}`} allowEmpty={false} value={roleEditUser.role} disabled={patching || needsReload} options={ROLES.map((r) => ({ key: r, label: ROLE_LABELS[r] }))} onChange={(v) => { roleEdit.closePanel(); void patch(roleEditUser, { role: v as Role }); }} />
        </Dialog>
      )}
      {confirmNode}
    </section>
  );
}
