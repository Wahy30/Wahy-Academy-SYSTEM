import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, errorText, HttpError, ROLE_LABELS, type Role } from '../../../web/api';
import { DataTable, NameText, StatusBadge } from '../../../web/components';
import { DisabledReason, reasonAttrs } from '../../../web/disabled-reason';

interface User {
  id: string;
  name: string;
  username: string;
  email: string | null;
  role: Role;
  active: boolean;
  totp_enabled: boolean;
  mfa_required: boolean;
  last_login_at: string | null;
  updated_at: string;
}
const ROLES = Object.keys(ROLE_LABELS) as Role[];
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }) : 'لم يدخل بعد');
const EMAIL_ERRORS: Record<string, string> = { 'email required': 'الإيميل مطلوب — ضيف إيميل الموظف (بيستخدمه في استعادة كلمة السر).', 'enter a valid email': 'اكتب إيميل صحيح.', 'username already taken': 'اسم المستخدم ده متاخد قبل كده. اختار اسم تاني.' };

/** شاشة المستخدمين — المالك بس (users.manage). الـ API هو اللي بيمنع، مش الواجهة. */
export function Users({ meId }: { meId: string }) {
  const [users, setUsers] = useState<User[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', username: '', email: '', role: 'sales' as Role, password: '' });
  const [emailDraft, setEmailDraft] = useState<{ id: string; value: string } | null>(null);
  const [roleEdit, setRoleEdit] = useState<string | null>(null);

  const [patching, setPatching] = useState(false), [needsReload, setNeedsReload] = useState(false);
  const patchLock = useRef(false);
  const conflictMessage = 'اتغيّر من حد تاني، حدّثنا القائمة، راجع وجرّب تاني';
  const load = () => api<{ users: User[] }>('GET', '/users').then((r) => { setUsers(r.users); setNeedsReload(false); return true; }, (e) => { setMsg(errorText(e)); return false; });
  useEffect(() => void load(), []);

  const act = async (fn: () => Promise<unknown>, ok: string, reloadOnConflict = false) => {
    setMsg(null);
    try {
      await fn();
      setMsg(ok);
      await load();
    } catch (e) {
      // decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
      if (reloadOnConflict && e instanceof HttpError && e.status === 409) {
        setNeedsReload(true);
        if (await load()) setMsg(conflictMessage);
      } else setMsg(errorText(e));
    }
  };

  const [creating, setCreating] = useState(false);
  const createLock = useRef(false); // قفل متزامن (ref) — الـ state لوحدها مبتلحقش قبل أول render
  async function create(e: FormEvent) {
    e.preventDefault();
    if (createLock.current) return;
    createLock.current = true;
    setCreating(true);
    try {
      await act(() => api('POST', '/users', form, undefined, EMAIL_ERRORS), 'اتعمل المستخدم.');
      setForm({ name: '', username: '', email: '', role: 'sales', password: '' });
    } finally {
      createLock.current = false;
      setCreating(false);
    }
  }

  const withPatchLock = async (fn: () => Promise<void>) => {
    if (patchLock.current) return;
    patchLock.current = true; setPatching(true);
    try { await fn(); } finally { patchLock.current = false; setPatching(false); }
  };
  const patch = (u: User, body: Partial<User>) => {
    if (needsReload) return;
    // تأكيد صريح بالاسم قبل تعطيل حساب — التعطيل بيقفل الجلسات فورًا
    if (body.active === false && u.active && !window.confirm(`تعطيل حساب ${u.name} (${ROLE_LABELS[u.role]})؟ هيتقفل فورًا وكل جلساته هتتنهي.`)) return;
    return withPatchLock(() => act(() => api('PATCH', `/users/${u.id}`, { ...body, expected_updated_at: u.updated_at }, undefined, EMAIL_ERRORS), 'اتحفظ.', true));
  };
  const saveEmail = (u: User) => {
    if (!emailDraft || emailDraft.id !== u.id) return;
    return withPatchLock(() => act(async () => { await api('PATCH', `/users/${u.id}`, { email: emailDraft.value, expected_updated_at: u.updated_at }, undefined, EMAIL_ERRORS); setEmailDraft(null); }, 'اتحفظ الإيميل.', true));
  };
  const reloadAfterConflict = () => withPatchLock(async () => { if (await load()) setMsg(conflictMessage); });
  const [issuedCode, setIssuedCode] = useState<{ name: string; code: string; expires_at: string } | null>(null);
  const resetPw = (u: User) => {
    // كود استعادة مرة واحدة بيوصل للشخص نفسه — الإدارة مبتحطش كلمة سر لحد (تشديد أمني، بند الاستعادة 1)
    if (!window.confirm(`إصدار كود استعادة كلمة سر لـ ${u.name}؟ الكود هيظهر مرة واحدة بس، وصالح لمدة 30 دقيقة، وكل إصدار بيرفع تنبيه.`)) return;
    void act(async () => {
      const r = await api<{ code: string; expires_at: string }>('POST', `/users/${u.id}/password-reset-code`);
      setIssuedCode({ name: u.name, code: r.code, expires_at: r.expires_at });
    }, 'اتصدر الكود — سلّمه للشخص نفسه.');
  };
  const reset2fa = (u: User) => {
    if (window.confirm(`مسح التحقق بخطوتين لـ ${u.name}؟ هيحتاج يفعله تاني.`)) void act(() => api('POST', `/users/${u.id}/2fa/reset`), 'اتمسح.');
  };

  return (
    <section>
      <h2>المستخدمين</h2>
      <p className="hint">حساب لكل فرد، ومفيش حساب مشترك. التحقق بخطوتين إجباري للمالك والإدارة.</p>
      {msg && <p className="note">{msg}</p>}
      {issuedCode && (
        <div className="invoice-state" role="alert">
          <p><strong>كود الاستعادة لـ {issuedCode.name} (بيظهر مرة واحدة بس، فانسخه وسلّمه للشخص نفسه دلوقتي):</strong></p>
          <p><code className="secret" dir="ltr">{issuedCode.code}</code> <button type="button" className="link" onClick={() => void navigator.clipboard?.writeText(issuedCode.code)}>نسخ</button></p>
          <p className="hint">صالح لحد {new Date(issuedCode.expires_at).toLocaleTimeString('ar-EG')}، وصاحبه بيختار كلمة سر جديدة بنفسه من شاشة الدخول، وكلمة سره القديمة بتموت أول ما يسترده. لو الحساب عليه تحقق بخطوتين هيطلب كود التطبيق كمان.</p>
          <button type="button" className="link" onClick={() => setIssuedCode(null)}>تم، اخفِ الكود</button>
        </div>
      )}
      {needsReload && <button type="button" disabled={patching} onClick={() => void reloadAfterConflict()}>تحديث البيانات</button>}
      <div className="users-table"><DataTable label="المستخدمين">
        <thead>
          <tr>
            <th>الاسم</th>
            <th>الإيميل</th>
            <th>الدور</th>
            <th>التحقق بخطوتين</th>
            <th>الحالة</th>
            <th className="cell-actions">إجراءات</th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} className={u.active ? '' : 'muted'}>
              <td><NameText>{u.name}</NameText><div className="hint" dir="ltr">{u.username}</div><div className="hint">آخر دخول: {fmt(u.last_login_at)}</div></td>
              <td dir="ltr" className="cell-wrap">{u.email ?? ''}{!u.email && (emailDraft?.id === u.id ? (
                <span>
                  <input aria-label={`إيميل ${u.name}`} placeholder="الإيميل" dir="ltr" value={emailDraft.value} onChange={(e) => setEmailDraft({ id: u.id, value: e.target.value })} />
                  <button type="button" className="link" disabled={patching || needsReload} onClick={() => void saveEmail(u)}>حفظ</button>
                  <button type="button" className="link" onClick={() => setEmailDraft(null)}>إلغاء</button>
                </span>
              ) : (
                <span><button type="button" className="link" onClick={() => setEmailDraft({ id: u.id, value: '' })}>ضيف الإيميل</button><span className="hint">مطلوب لاستعادة كلمة السر</span></span>
              ))}</td>
              <td>
                {roleEdit === u.id && u.id !== meId ? (
                  <select autoFocus aria-label={`دور المستخدم: ${u.name}`} value={u.role} disabled={patching || needsReload} onChange={(e) => { setRoleEdit(null); void patch(u, { role: e.target.value as Role }); }} onBlur={() => setRoleEdit(null)}>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                ) : (
                  <>
                    {ROLE_LABELS[u.role]}{' '}
                    {u.id !== meId && <button type="button" className="link row-link" disabled={patching || needsReload} onClick={() => setRoleEdit(u.id)}>تغيير</button>}
                  </>
                )}
              </td>
              <td>{u.totp_enabled ? 'مفعّل' : u.mfa_required ? 'مطلوب أول دخول' : 'غير مفعّل'}</td>
              <td className="cell-nowrap">
                <StatusBadge>{u.active ? 'نشط' : 'غير نشط'}</StatusBadge>{' '}
                <button type="button" className="link" disabled={u.id === meId || patching || needsReload} {...reasonAttrs(u.id === meId ? 'مش ممكن تغيّر حالة حسابك بنفسك.' : patching || needsReload ? 'فيه تحديث شغال، استنى لما يخلص.' : null, 'user-toggle-' + u.id)} onClick={() => void patch(u, { active: !u.active })}>
                  {u.active ? 'تعطيل' : 'تفعيل'}
                </button>
                {(u.id === meId || patching || needsReload) && <DisabledReason id={'user-toggle-' + u.id}>{u.id === meId ? 'مش ممكن تغيّر حالة حسابك بنفسك.' : 'فيه تحديث شغال، استنى لما يخلص.'}</DisabledReason>}
              </td>
              <td className="cell-actions">
                <details className="row-menu">
                  <summary aria-label={`إجراءات ${u.name}`}>⋯</summary>
                  <div className="row-menu-panel">
                    <button type="button" className="link" onClick={() => resetPw(u)}>كود استعادة</button>
                    {u.totp_enabled && <button type="button" className="link" onClick={() => reset2fa(u)}>مسح التحقق بخطوتين</button>}
                  </div>
                </details>
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable></div>

      <form noValidate className="card inline-form" onSubmit={create}>
        <h3>مستخدم جديد</h3>
        {/* proposed by engineer, ChatGPT and Gemini; owners have NOT seen it */}
        <input aria-label="الاسم" placeholder="الاسم" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <input aria-label="اسم المستخدم" placeholder="اسم المستخدم" dir="ltr" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
        <input type="email" aria-label="الإيميل" placeholder="الإيميل" dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        <select aria-label="دور المستخدم الجديد" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
        <input type="password" aria-label="كلمة سر مؤقتة" placeholder="كلمة سر مؤقتة" dir="ltr" autoComplete="new-password" minLength={10} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
        <button type="submit" disabled={creating}>إضافة</button>
      </form>
    </section>
  );
}
