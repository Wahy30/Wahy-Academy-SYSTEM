import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, errorText, HttpError, ROLE_LABELS, type Role } from '../../../web/api';
import { DataTable } from '../../../web/components';

interface User {
  id: string;
  name: string;
  username: string;
  role: Role;
  active: boolean;
  totp_enabled: boolean;
  mfa_required: boolean;
  last_login_at: string | null;
  updated_at: string;
}
const ROLES = Object.keys(ROLE_LABELS) as Role[];
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo' }) : '—');

/** شاشة المستخدمين — المالك بس (users.manage). الـ API هو اللي بيمنع، مش الواجهة. */
export function Users({ meId }: { meId: string }) {
  const [users, setUsers] = useState<User[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', username: '', role: 'sales' as Role, password: '' });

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
      await act(() => api('POST', '/users', form, undefined, { 'username already taken': 'اسم المستخدم ده متاخد قبل كده. اختار اسم تاني.' }), 'اتعمل المستخدم.');
      setForm({ name: '', username: '', role: 'sales', password: '' });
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
    return withPatchLock(() => act(() => api('PATCH', `/users/${u.id}`, { ...body, expected_updated_at: u.updated_at }), 'اتحفظ.', true));
  };
  const reloadAfterConflict = () => withPatchLock(async () => { if (await load()) setMsg(conflictMessage); });
  const [issuedCode, setIssuedCode] = useState<{ name: string; code: string; expires_at: string } | null>(null);
  const resetPw = (u: User) => {
    // كود استعادة مرة واحدة بيوصل للشخص نفسه — الإدارة مبتحطش كلمة سر لحد (تشديد أمني، بند الاستعادة ١)
    if (!window.confirm(`إصدار كود استعادة كلمة سر لـ ${u.name}؟ الكود هيظهر مرة واحدة بس، وصالح لمدة ٣٠ دقيقة، وكل إصدار بيرفع تنبيه.`)) return;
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
      <p className="hint">حساب لكل فرد — مفيش حساب مشترك. التحقق بخطوتين إجباري للمالك والإدارة.</p>
      {msg && <p className="note">{msg}</p>}
      {issuedCode && (
        <div className="invoice-state" role="alert">
          <p><strong>كود الاستعادة لـ {issuedCode.name} (بيظهر مرة واحدة بس — انسخه وسلّمه للشخص نفسه دلوقتي):</strong></p>
          <p><code className="secret" dir="ltr">{issuedCode.code}</code> <button type="button" className="link" onClick={() => void navigator.clipboard?.writeText(issuedCode.code)}>نسخ</button></p>
          <p className="hint">صالح لحد {new Date(issuedCode.expires_at).toLocaleTimeString('ar-EG')} — صاحبه بيختار كلمة سر جديدة بنفسه من شاشة الدخول، وكلمة سره القديمة بتموت أول ما يسترده. لو الحساب عليه تحقق بخطوتين هيطلب كود التطبيق كمان.</p>
          <button type="button" className="link" onClick={() => setIssuedCode(null)}>تم، اخفِ الكود</button>
        </div>
      )}
      {needsReload && <button type="button" disabled={patching} onClick={() => void reloadAfterConflict()}>إعادة تحميل القائمة</button>}
      <DataTable label="المستخدمين">
        <thead>
          <tr>
            <th>الاسم</th>
            <th>اسم المستخدم</th>
            <th>الدور</th>
            <th>2FA</th>
            <th>آخر دخول</th>
            <th>الحالة</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} className={u.active ? '' : 'muted'}>
              <td>{u.name}</td>
              <td dir="ltr">{u.username}</td>
              <td>
                {/* proposed by engineer, ChatGPT and Gemini; owners have NOT seen it */}
                <select aria-label={`دور المستخدم: ${u.name}`} value={u.role} disabled={u.id === meId || patching || needsReload} onChange={(e) => void patch(u, { role: e.target.value as Role })}>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </td>
              <td>{u.totp_enabled ? 'مفعل' : u.mfa_required ? 'مطلوب أول دخول' : '—'}</td>
              <td>{fmt(u.last_login_at)}</td>
              <td>
                <button type="button" className="link" disabled={u.id === meId || patching || needsReload} onClick={() => void patch(u, { active: !u.active })}>
                  {u.active ? 'فعال (تعطيل)' : 'متعطل (تفعيل)'}
                </button>
              </td>
              <td>
                <button type="button" className="link" onClick={() => resetPw(u)}>
                  كود استعادة
                </button>
                {u.totp_enabled && (
                  <button type="button" className="link" onClick={() => reset2fa(u)}>
                    مسح 2FA
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable>

      <form className="card inline-form" onSubmit={create}>
        <h3>مستخدم جديد</h3>
        {/* proposed by engineer, ChatGPT and Gemini; owners have NOT seen it */}
        <input aria-label="الاسم" placeholder="الاسم" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <input aria-label="اسم المستخدم" placeholder="اسم المستخدم" dir="ltr" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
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
