import { useEffect, useState, type FormEvent } from 'react';
import { api, errorText, ROLE_LABELS, type Role } from '../../../web/api';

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
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }) : '—');

/** شاشة المستخدمين — المالك بس (users.manage). الـ API هو اللي بيمنع، مش الواجهة. */
export function Users({ meId }: { meId: string }) {
  const [users, setUsers] = useState<User[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', username: '', role: 'sales' as Role, password: '' });

  const load = () => api<{ users: User[] }>('GET', '/users').then((r) => setUsers(r.users), (e) => setMsg(errorText(e)));
  useEffect(() => void load(), []);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg(ok);
      await load();
    } catch (e) {
      setMsg(errorText(e));
    }
  };

  async function create(e: FormEvent) {
    e.preventDefault();
    await act(() => api('POST', '/users', form), 'اتعمل المستخدم.');
    setForm({ name: '', username: '', role: 'sales', password: '' });
  }

  const patch = (u: User, body: Partial<User>) => act(() => api('PATCH', `/users/${u.id}`, { ...body, expected_updated_at: u.updated_at }), 'اتحفظ.');
  const resetPw = (u: User) => {
    const password = window.prompt(`كلمة سر مؤقتة جديدة لـ ${u.name} (١٠ حروف على الأقل):`);
    if (password) void act(() => api('POST', `/users/${u.id}/password`, { password }), 'اتغيرت كلمة السر واتقفلت جلساته.');
  };
  const reset2fa = (u: User) => {
    if (window.confirm(`مسح التحقق بخطوتين لـ ${u.name}؟ هيحتاج يفعله تاني.`)) void act(() => api('POST', `/users/${u.id}/2fa/reset`), 'اتمسح.');
  };

  return (
    <section>
      <h2>المستخدمين</h2>
      <p className="hint">حساب لكل فرد — مفيش حساب مشترك. التحقق بخطوتين إجباري للمالك والإدارة.</p>
      {msg && <p className="note">{msg}</p>}
      <table>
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
                <select value={u.role} disabled={u.id === meId} onChange={(e) => void patch(u, { role: e.target.value as Role })}>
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
                <button type="button" className="link" disabled={u.id === meId} onClick={() => void patch(u, { active: !u.active })}>
                  {u.active ? 'فعال (تعطيل)' : 'متعطل (تفعيل)'}
                </button>
              </td>
              <td>
                <button type="button" className="link" onClick={() => resetPw(u)}>
                  كلمة سر مؤقتة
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
      </table>

      <form className="card inline-form" onSubmit={create}>
        <h3>مستخدم جديد</h3>
        <input placeholder="الاسم" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <input placeholder="اسم المستخدم" dir="ltr" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
        <input type="password" placeholder="كلمة سر مؤقتة" dir="ltr" autoComplete="new-password" minLength={10} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
        <button type="submit">إضافة</button>
      </form>
    </section>
  );
}
