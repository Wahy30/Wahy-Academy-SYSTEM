// شاشة صلاحيات الأدوار (طلب أحمد 6 ديسمبر 2026): مصفوفة دور × صلاحية على شكل أودو —
// نفس شريط التحكم (مسار + بحث + فلاتر)، جدول لكل مجال صلاحيات، checkbox لكل خلية، والنطاق جنبها.
// القيم الافتراضية جاية من مصفوفة الكود نفسها (ROLE_GRANTS)، وأي تعديل بيتحفظ ويطبق فعليًا على الـAPI.
import { useEffect, useMemo, useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { PERMISSION_AREA, PERMISSION_LABELS, PERMISSIONS, ROLE_GRANTS, type Permission, type Scope } from '../../../contracts/permissions';
import { ROLES, type Role } from '../../../contracts/types';
import './permissions.css';

type Grants = Partial<Record<Permission, Scope | null>>;
type View = { roles: Role[]; permissions: Permission[]; defaults: Record<Role, Grants>; grants: Record<Role, Grants>; overrides?: Partial<Record<Role, Grants>>; updated_at: string | null };
const ROLE_LABEL: Record<Role, string> = { owner: 'المالك', admin: 'الإدارة', accountant: 'المحاسب', marketing: 'التسويق', sales: 'المبيعات', coordinator: 'التنسيق', teacher: 'المدرس' };
const SCOPE_LABEL: Record<Scope, string> = { all: 'الكل', own: 'صفوفه', team: 'الفريق', active_only: 'الساري فقط' };
const SCOPES: Scope[] = ['all', 'own', 'team', 'active_only'];
const sorted = (g: Grants) => Object.keys(g).sort().map(k => [k, g[k as Permission]]);
// القيمة الفعّالة: مفتاح موجود = قيمته (وnull معناها ممنوع)، مفتاح غايب = الافتراضي.
const eff = (g: Grants, d: Grants, p: Permission): Scope | null => (p in g ? g[p] ?? null : d[p] ?? null);
// مقارنة فعّالة على اتحاد المفاتيح: «معدّل» و«فيه تعديلات» لازم يتحسبوا من القيم نفسها مش من flag.
const sameEff = (a: Grants, b: Grants, d: Grants) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b), ...Object.keys(d)]);
  for (const k of keys) if (eff(a, d, k as Permission) !== eff(b, d, k as Permission)) return false;
  return true;
};

export function Permissions({ me }: { me: Me }) {
  const [view, setView] = useState<View | null>(null), [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<Record<Role, Grants>> | null>(null);
  const [query, setQuery] = useState(''), [role, setRole] = useState<Role | ''>('');
  const [busy, setBusy] = useState(false), [flash, setFlash] = useState<string | null>(null), [readOnly, setReadOnly] = useState(false);

  // لو الـAPI لسه مش منشور (الفرع ده قبل الدمج) الشاشة بتفضل تعرض مصفوفة الكود نفسها للقراءة،
  // وبتقول إن الحفظ محتاج الـAPI — مفيش واجهة بتوعد بحفظ مش موجود.
  const load = () => {
    setError(null);
    api<View>('GET', '/permissions/roles').then(
      // المسودة من الاستثناءات نفسها (overrides) مش من القيم الفعّالة: الفعّالة بتخفي المنع لأنها بتدمج الافتراضي.
      v => { setView(v); setDraft(v.overrides ?? {}); setReadOnly(false); },
      () => {
        const defaults = ROLE_GRANTS as Record<Role, Grants>;
        setView({ roles: [...ROLES], permissions: [...PERMISSIONS], defaults, grants: defaults, overrides: {}, updated_at: null });
        setDraft({}); setReadOnly(true);
      });
  };
  useEffect(load, []);

  const current = draft ?? view?.overrides ?? null;
  const dirty = useMemo(() => {
    if (!view || !current) return [] as Role[];
    return ROLES.filter(r => !sameEff(current[r] ?? {}, view.overrides?.[r] ?? {}, view.defaults[r] ?? {}));
  }, [view, current]);

  // scope = undefined معناه «رجوع للافتراضي» (المفتاح بيتشال)، وnull معناه «ممنوع صريح».
  const setCell = (r: Role, p: Permission, scope: Scope | null | undefined) => setDraft(d => {
    const base = { ...(d ?? view?.overrides ?? {}) } as Partial<Record<Role, Grants>>;
    const row: Grants = { ...(base[r] ?? {}) };
    if (scope === undefined) delete row[p]; else row[p] = scope;
    base[r] = row;
    return base;
  });
  const resetRole = (r: Role) => setDraft(d => {
    const base = { ...(d ?? view?.grants ?? {}) } as Record<Role, Grants>;
    base[r] = {};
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
        for (const [k, v] of Object.entries(row)) grants[k] = v ?? null;
        // مفيش مفاتيح = الدور رجع للافتراضي بالكامل؛ بنبعت {} عشان الـAPI يمسح استثناءاته.
        // {} معناها «الدور رجع للافتراضي بالكامل» — الـAPI بيستبدل خريطة الاستثناءات.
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

  const areas = [...new Set(view.permissions.map(p => PERMISSION_AREA[p] ?? 'أخرى'))];
  const visible = view.permissions.filter(p => {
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
            <thead><tr><th className="perm-role-col">الدور</th>{perms.map(p => <th key={p} title={p}><span className="perm-name">{PERMISSION_LABELS[p]}</span><code>{p}</code></th>)}</tr></thead>
            <tbody>{roles.map(r => {
              const isDefault = sameEff(current[r] ?? {}, view.defaults[r] ?? {}, view.defaults[r] ?? {});
              // زرار «إعادة تعيين» بيظهر لما يكون فيه استثناء محفوظ للدور، حتى لو قيمته زي الافتراضي.
              const hasOverride = Object.keys(current[r] ?? {}).length > 0;
              return <tr key={r}>
                <th scope="row" className="perm-role-col">
                  <span>{ROLE_LABEL[r]}</span>
                  {!isDefault && <span className="perm-changed" title="مختلف عن الافتراضي">معدّل</span>}
                  {canEdit && hasOverride && <button type="button" className="link perm-reset" disabled={busy} onClick={() => resetRole(r)}>إعادة تعيين للافتراضي</button>}
                </th>
                {perms.map(p => {
                  const def = view.defaults[r]?.[p] ?? null, scope = eff(current[r] ?? {}, view.defaults[r] ?? {}, p);
                  const changed = scope !== def;
                  // الحالة اللي في المسودة: غايب = افتراضي، null = ممنوع، غير كده = نطاق.
                  const row = current[r] ?? {};
                  const state = p in row ? (row[p] ?? 'deny') : 'default';
                  return <td key={p} className={changed ? 'perm-cell changed' : 'perm-cell'}>
                    <select aria-label={ROLE_LABEL[r] + ' — ' + PERMISSION_LABELS[p]} value={state} disabled={!canEdit || busy}
                      onChange={e => { const v = e.target.value; setCell(r, p, v === 'default' ? undefined : v === 'deny' ? null : v as Scope); }}>
                      <option value="default">افتراضي{def ? ' (' + SCOPE_LABEL[def] + ')' : ' (ممنوع)'}</option>
                      <option value="deny">ممنوع</option>
                      {SCOPES.map(s => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}
                    </select>
                  </td>;
                })}
              </tr>;
            })}</tbody>
          </table>
        </div>
      </section>;
    })}
    <p className="hint">الافتراضي هو مصفوفة الكود نفسها؛ «معدّل» معناه إن الدور ده مختلف عن الافتراضي، و«إعادة تعيين للافتراضي» بترجّعه للمصفوفة الأصلية. الحفظ بيطبّق على الـAPI مش على الواجهة بس.{view.updated_at ? ' آخر تعديل: ' + new Date(view.updated_at).toLocaleString('ar-EG') : ''}</p>
  </div>;
}
