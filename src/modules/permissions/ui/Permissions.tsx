// شاشة صلاحيات الأدوار (طلب أحمد 6 ديسمبر 2026): مصفوفة دور × صلاحية على شكل أودو —
// نفس شريط التحكم (مسار + بحث + فلاتر)، جدول لكل مجال صلاحيات، checkbox لكل خلية، والنطاق جنبها.
// القيم الافتراضية جاية من مصفوفة الكود نفسها (ROLE_GRANTS)، وأي تعديل بيتحفظ ويطبق فعليًا على الـAPI.
import { useEffect, useMemo, useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { PERMISSION_AREA, PERMISSION_LABELS, PERMISSIONS, PERMISSIONS_NO_EFFECT, PERMISSION_LOCKS, PERMISSION_WARNINGS, ROLE_GRANTS, type Permission, type Scope } from '../../../contracts/permissions';
import { ROLES, type Role } from '../../../contracts/types';
import './permissions.css';

type Grants = Partial<Record<Permission, Scope>>;
type View = { roles: Role[]; permissions: Permission[]; defaults: Record<Role, Grants>; grants: Record<Role, Grants>; updated_at: string | null };
const ROLE_LABEL: Record<Role, string> = { owner: 'المالك', admin: 'الإدارة', accountant: 'المحاسب', marketing: 'التسويق', sales: 'المبيعات', coordinator: 'التنسيق', teacher: 'المدرس' };
const SCOPE_LABEL: Record<Scope, string> = { all: 'الكل', own: 'صفوفه', team: 'الفريق', active_only: 'الساري فقط' };
const SCOPES: Scope[] = ['all', 'own', 'team', 'active_only'];
const sorted = (g: Grants) => Object.keys(g).sort().map(k => [k, g[k as Permission]]);
const same = (a: Grants, b: Grants) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

export function Permissions({ me }: { me: Me }) {
  const [view, setView] = useState<View | null>(null), [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<Role, Grants> | null>(null);
  const [query, setQuery] = useState(''), [role, setRole] = useState<Role | ''>('');
  const [busy, setBusy] = useState(false), [flash, setFlash] = useState<string | null>(null), [readOnly, setReadOnly] = useState(false);

  // لو الـAPI لسه مش منشور (الفرع ده قبل الدمج) الشاشة بتفضل تعرض مصفوفة الكود نفسها للقراءة،
  // وبتقول إن الحفظ محتاج الـAPI — مفيش واجهة بتوعد بحفظ مش موجود.
  const load = () => {
    setError(null);
    api<View>('GET', '/permissions/roles').then(
      v => { setView(v); setDraft(v.grants); setReadOnly(false); },
      () => {
        const defaults = ROLE_GRANTS as Record<Role, Grants>;
        setView({ roles: [...ROLES], permissions: [...PERMISSIONS], defaults, grants: defaults, updated_at: null });
        setDraft(defaults); setReadOnly(true);
      });
  };
  useEffect(load, []);

  const current = draft ?? view?.grants ?? null;
  const dirty = useMemo(() => {
    if (!view || !current) return [] as Role[];
    return ROLES.filter(r => !same(current[r] ?? {}, view.defaults[r] ?? {}));
  }, [view, current]);

  const setCell = (r: Role, p: Permission, scope: Scope | null) => setDraft(d => {
    const base = { ...(d ?? view?.grants ?? {}) } as Record<Role, Grants>;
    const row: Grants = { ...(base[r] ?? {}) };
    if (scope === null) delete row[p]; else row[p] = scope;
    base[r] = row;
    return base;
  });
  const resetRole = (r: Role) => setDraft(d => {
    const base = { ...(d ?? view?.grants ?? {}) } as Record<Role, Grants>;
    base[r] = { ...(view?.defaults[r] ?? {}) };
    return base;
  });

  const save = async () => {
    if (!view || !current || busy) return;
    setBusy(true); setFlash('جارٍ الحفظ…');
    try {
      for (const r of dirty) {
        const row = current[r] ?? {};
        // بنبعت الفرق عن الافتراضي بس: الممنوح = النطاق، والممنوع = null.
        const grants: Record<string, Scope | null> = {};
        const keys = new Set([...Object.keys(row), ...Object.keys(view.defaults[r] ?? {})]);
        for (const k of keys) {
          const now = row[k as Permission] ?? null, def = (view.defaults[r] ?? {})[k as Permission] ?? null;
          if (now !== def) grants[k] = now;
        }
        await api('PATCH', '/permissions/roles/' + r, { grants });
      }
      setFlash('اتحفظ. الصلاحيات بتتطبق على الـAPI فورًا.');
      load();
    } catch (e) { setFlash(errorText(e)); }
    finally { setBusy(false); }
  };

  const canEdit = me.user.role === 'owner' && !readOnly;
  useToolbar({
    variant: 'odoo',
    actions: canEdit ? <>
      <button type="button" className="primary-action" disabled={busy || !dirty.length} onClick={() => void save()}>حفظ التغييرات{dirty.length ? ' (' + dirty.length + ')' : ''}</button>
      <button type="button" className="billing-secondary" disabled={busy || !dirty.length} onClick={() => setDraft(view ? view.grants : null)}>تراجع</button>
    </> : <span className="billing-notice" role="note">تعديل الصلاحيات للمالك بس.</span>,
    search: { label: 'بحث بالصلاحية', value: query, onChange: setQuery, placeholder: 'اكتب اسم الصلاحية أو مفتاحها' },
    filters: <>
      {ROLES.map(r => <button key={r} type="button" className="secondary wahy-odoo-filter-chip" aria-pressed={role === r} onClick={() => setRole(role === r ? '' : r)}>{ROLE_LABEL[r]}</button>)}
    </>,
  }, JSON.stringify([busy, dirty.length, query, role, !!view]));

  if (error) return <p role="alert" className="billing-notice">{error}</p>;
  if (!view || !current) return <p role="status">جارٍ تحميل الصلاحيات…</p>;

  const noEffect = view.permissions.filter(p => PERMISSIONS_NO_EFFECT.includes(p));
  const shown = view.permissions.filter(p => !PERMISSIONS_NO_EFFECT.includes(p));
  const areas = [...new Set(shown.map(p => PERMISSION_AREA[p] ?? 'أخرى'))];
  const visible = shown.filter(p => {
    const q = query.trim().toLowerCase();
    const hit = !q || PERMISSION_LABELS[p].toLowerCase().includes(q) || p.toLowerCase().includes(q);
    const byRole = !role || !!current[role]?.[p] || !!view.defaults[role]?.[p];
    return hit && byRole;
  });
  const roles: Role[] = role ? [role] : [...ROLES];

  return <div className="permissions-screen">
    {flash && <p className="note" role="status">{flash}</p>}
    {readOnly && <p className="billing-notice" role="note">الشاشة دي بتعرض مصفوفة الكود الافتراضية. الحفظ والاستثناءات بيتفعّلوا بعد نشر الـAPI (الفرع لسه ما اتدمجش).</p>}
    {dirty.length > 0 && <p className="hint" role="status">فيه تعديلات مش متحفظة على: {dirty.map(r => ROLE_LABEL[r]).join('، ')}.</p>}
    {areas.map(area => {
      const perms = visible.filter(p => (PERMISSION_AREA[p] ?? 'أخرى') === area);
      if (!perms.length) return null;
      return <section className="card perm-area" key={area}>
        <h3>{area}</h3>
        <div className="table-scroll">
          <table className="perm-table">
            <thead><tr><th className="perm-role-col">الدور</th>{perms.map(p => <th key={p} title={p}><span className="perm-name">{PERMISSION_LABELS[p]}</span><code>{p}</code>{PERMISSION_LOCKS[p] && <span className="perm-lock" role="note">{'🔒 مقفولة: ' + PERMISSION_LOCKS[p]}</span>}{!PERMISSION_LOCKS[p] && PERMISSION_WARNINGS[p] && <span className="perm-lock perm-warn" role="note" title={PERMISSION_WARNINGS[p]}>⚠️ أثر جزئي: جزء من الصلاحية دي لسه مقفول بالسيرفر</span>}</th>)}</tr></thead>
            <tbody>{roles.map(r => {
              const isDefault = same(current[r] ?? {}, view.defaults[r] ?? {});
              return <tr key={r}>
                <th scope="row" className="perm-role-col">
                  <span>{ROLE_LABEL[r]}</span>
                  {!isDefault && <span className="perm-changed" title="مختلف عن الافتراضي">معدّل</span>}
                  {canEdit && !isDefault && <button type="button" className="link perm-reset" disabled={busy} onClick={() => resetRole(r)}>إعادة تعيين للافتراضي</button>}
                </th>
                {perms.map(p => {
                  const scope = current[r]?.[p] ?? null, def = view.defaults[r]?.[p] ?? null;
                  const changed = scope !== def, locked = !!PERMISSION_LOCKS[p], partial = !locked && !!PERMISSION_WARNINGS[p];
                  return <td key={p} className={changed ? 'perm-cell changed' : 'perm-cell'}>
                    <label className="perm-check">
                      <input type="checkbox" checked={!!scope} disabled={!canEdit || busy || locked} aria-label={ROLE_LABEL[r] + ' — ' + PERMISSION_LABELS[p]}
                        onChange={e => setCell(r, p, e.target.checked ? (def ?? 'all') : null)} />
                    </label>
                    {partial && <span className="perm-cell-warn" role="img" aria-label="جزء من الصلاحية لسه مقفول بالسيرفر" title="جزء من الصلاحية لسه مقفول بالسيرفر">⚠️</span>}
                    {scope && <select aria-label={'نطاق ' + PERMISSION_LABELS[p] + ' لـ' + ROLE_LABEL[r]} value={scope} disabled={!canEdit || busy || locked} onChange={e => setCell(r, p, e.target.value as Scope)}>
                      {SCOPES.map(s => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}
                    </select>}
                  </td>;
                })}
              </tr>;
            })}</tbody>
          </table>
        </div>
      </section>;
    })}
    {noEffect.length > 0 && <p className="hint perm-noeffect" role="note">مفاتيح معلنة في العقد بس ملهاش أثر فعلي لحد دلوقتي، السيرفر مش بيقرأها على أي مسار، فمش بتتعرض كصلاحيات: {noEffect.map(p => PERMISSION_LABELS[p] + ' (' + p + ')').join('، ')}.</p>}
    <p className="hint">الافتراضي هو مصفوفة الكود نفسها؛ «معدّل» معناه إن الدور ده مختلف عن الافتراضي، و«إعادة تعيين للافتراضي» بترجّعه للمصفوفة الأصلية. الحفظ بيطبّق على الـAPI مش على الواجهة بس.{view.updated_at ? ' آخر تعديل: ' + new Date(view.updated_at).toLocaleString('ar-EG') : ''}</p>
  </div>;
}
