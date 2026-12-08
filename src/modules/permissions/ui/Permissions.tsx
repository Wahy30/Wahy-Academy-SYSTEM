// شاشة صلاحيات الأدوار (طلب أحمد 6 ديسمبر 2026): مصفوفة دور × صلاحية على شكل أودو —
import { DataTable } from '../../../web/components';
import { ScreenContainer } from '../../../web/ViewContainer';
// نفس شريط التحكم (مسار + بحث + فلاتر)، جدول لكل مجال صلاحيات، checkbox لكل خلية، والنطاق جنبها.
// القيم الافتراضية جاية من مصفوفة الكود نفسها (ROLE_GRANTS)، وأي تعديل بيتحفظ ويطبق فعليًا على الـAPI.
import { useEffect, useMemo, useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { PERMISSION_AREA, PERMISSION_LABELS, PERMISSIONS, PERMISSIONS_NO_EFFECT, PERMISSION_LOCKS, PERMISSION_NO_EFFECT_REASON, PERMISSION_WARNINGS, ROLE_GRANTS, type Permission, type Scope } from '../../../contracts/permissions';
import { ROLES, type Role } from '../../../contracts/types';
import { CheckField, FormNotices, type FormNoticeTone } from '../../../web/form';
import { ActionButton } from '../../../web/actions';
import { useConfirm } from '../../../web/dialog';
import './permissions.css';

type Grants = Partial<Record<Permission, Scope | null>>;
type View = { roles: Role[]; permissions: Permission[]; defaults: Record<Role, Grants>; grants: Record<Role, Grants>; overrides?: Partial<Record<Role, Grants>>; updated_at: string | null };
const ROLE_LABEL: Record<Role, string> = { owner: 'المالك', admin: 'الإدارة', accountant: 'المحاسب', marketing: 'التسويق', sales: 'المبيعات', coordinator: 'التنسيق', teacher: 'المدرس' };
// ترحيل الـcheckbox على CheckField المشترك (٨ ديسمبر ٢٠٢٦) — جدول جدول، وكل جدول بيتخرج من القايمة دي
// في كوميته. اللي لسه بره القايمة بيفضل على الـinput الخام بنفس السلوك بالحرف.
const CHECKFIELD_AREAS = new Set<string>(['الأسر','الفواتير والحسابات','أخرى','المدرسين','الاشتراكات والحضور','التجارب','تقارير التقدم','موافقات الآراء','الإرسال لشريحة','الشارتر','المرتبات','الصرف الإعلاني','المهام','التقارير','الإعدادات والاستيراد','المستخدمين والصلاحيات','تشغيل السيستم','الحساب']);
const SCOPE_LABEL: Record<Scope, string> = { all: 'الكل', own: 'صفوفه', team: 'الفريق', active_only: 'الساري فقط' };
const SCOPES: Scope[] = ['all', 'own', 'team', 'active_only'];
// معرّف سطر سبب المفتاح المقفول: الكنترول المعطّل بيشاور عليه بـaria-describedby، فالسبب
// بيتقال مع الحقل نفسه لقارئ الشاشة بدل ما يفضل نص في رأس العمود بس.
const reasonId = (p: Permission) => 'perm-reason-' + p;
// أثر إرجاع الدور للافتراضي: كام خانة هتتغير قيمتها وكام مجال — بيتحسب من نفس مقارنة «الفعّال»،
// لأن الإرجاع بيفضّي استثناءات الدور كله، مش الجدول اللي المستخدم واقف فيه.
const resetImpact = (cur: Grants, def: Grants) => {
  const keys = new Set<string>([...Object.keys(cur), ...Object.keys(def)]);
  const changed = [...keys].filter(k => eff(cur, def, k as Permission) !== (def[k as Permission] ?? null));
  const areas = new Set(changed.map(k => PERMISSION_AREA[k as Permission] ?? 'أخرى'));
  return { cells: changed.length, areas: areas.size };
};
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
  // الموبايل: الشريط مطوي افتراضيًا (قياس ٨ ديسمبر: ٢٨٩px = ٣٤٪ من شاشة ٣٩٠×٨٤٤ قبل أول جدول).
  const [rolesOpen, setRolesOpen] = useState(false);
  const [query, setQuery] = useState(''), [role, setRole] = useState<Role | ''>('');
  const [busy, setBusy] = useState(false), [flash, setFlash] = useState<string | null>(null), [readOnly, setReadOnly] = useState(false);
  // نغمة الإشعار جزء من معناه: «جارٍ الحفظ» معلومة، و«اتحفظ» نجاح، ونص الخطأ خطر — كلهم نفس الشريط المشترك.
  const [flashTone, setFlashTone] = useState<FormNoticeTone>('info');
  const confirm = useConfirm();
  const say = (text: string, tone: FormNoticeTone) => { setFlash(text); setFlashTone(tone); };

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
    setBusy(true); say('جارٍ الحفظ…', 'info');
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
      say('اتحفظ. الصلاحيات بتتطبق على الـAPI فورًا.', 'success');
      load();
    } catch (e) { say(errorText(e), 'danger'); }
    finally { setBusy(false); }
  };

  const canEdit = me.user.role === 'owner' && !readOnly;
  // الإرجاع إجراء على الدور كله (بيلمس ١٨ جدول)، فبيتأكد بالأرقام قبل ما ينفّذ — والحوار من المكوّن المشترك.
  const askReset = async (r: Role) => {
    if (!view || !current) return;
    const { cells, areas } = resetImpact(current[r] ?? {}, view.defaults[r] ?? {});
    const ok = await confirm.ask({
      title: 'إرجاع دور ' + ROLE_LABEL[r] + ' للافتراضي',
      body: <p>هيتغيّر <b>{cells}</b> {cells === 1 ? 'خانة' : 'خانات'} في <b>{areas}</b> {areas === 1 ? 'مجال' : 'مجالات'} عبر الجداول كلها — ده بيلغي كل استثناءات الدور، مش الجدول اللي قدامك بس. تكمل؟</p>,
      confirmLabel: 'إرجاع للافتراضي',
    });
    if (ok) resetRole(r);
  };
  // قرار ٨ ديسمبر ٢٠٢٦: زراير الشريط على ActionButton المشترك — نفس الكومبوننت اللي كل الشاشات بتستعمله،
  // والتقفيل بيجي من `action.allowed` مع سبب ظاهر بدل `disabled` من غير تفسير.
  const saveAction = { visible: true, allowed: dirty.length > 0, reason: 'مفيش تعديلات لسه — مفيش حاجة تتحفظ.' };
  const undoAction = { visible: true, allowed: dirty.length > 0, reason: 'مفيش تعديلات تترجع.' };
  useToolbar({
    actions: canEdit ? <>
      <ActionButton action={saveAction} busy={busy} tone="primary" label={'حفظ التغييرات' + (dirty.length ? ' (' + dirty.length + ')' : '')} onClick={() => void save()} />
      <ActionButton action={undoAction} busy={busy} tone="secondary" label="تراجع" onClick={() => setDraft(view ? view.grants : null)} />
    </> : <span className="billing-notice" role="note">تعديل الصلاحيات للمالك بس.</span>,
    search: { label: 'بحث بالصلاحية', value: query, onChange: setQuery, placeholder: 'اكتب اسم الصلاحية أو مفتاحها' },
    filters: <>
      {ROLES.map(r => <button key={r} type="button" className="secondary wahy-odoo-filter-chip" aria-pressed={role === r} onClick={() => setRole(role === r ? '' : r)}>{ROLE_LABEL[r]}</button>)}
    </>,
  }, JSON.stringify([busy, dirty.length, query, role, !!view]));

  if (error) return <p role="alert" className="billing-notice">{error}</p>;
  if (!view || !current) return <p role="status">جارٍ تحميل الصلاحيات…</p>;

  const noEffect = view.permissions.filter(p => PERMISSIONS_NO_EFFECT.includes(p));
  // قرار 7 ديسمبر 2026: المفتاح اللي السيرفر بيرفضه بيظهر «مش فعّال» مع السبب بدل ما يتشال من الجدول —
  // الشاشة ما تعرضش مفتاح كأنه شغّال وهو مش شغّال.
  const rolesWithOverrides = ROLES.filter(r => resetImpact(current[r] ?? {}, view.defaults[r] ?? {}).cells > 0).length;
  const dead = new Set<Permission>(noEffect);
  const shown = view.permissions;
  const areas = [...new Set(shown.map(p => PERMISSION_AREA[p] ?? 'أخرى'))];
  const visible = shown.filter(p => {
    const q = query.trim().toLowerCase();
    const hit = !q || PERMISSION_LABELS[p].toLowerCase().includes(q) || p.toLowerCase().includes(q);
    const byRole = !role || !!current[role]?.[p] || !!view.defaults[role]?.[p];
    return hit && byRole;
  });
  const roles: Role[] = role ? [role] : [...ROLES];

  return <ScreenContainer as="div" className="permissions-screen" width="wide">
    <FormNotices label="تنبيهات شاشة الصلاحيات" items={[
      flash ? { key: 'flash', content: flash, tone: flashTone, role: flashTone === 'danger' ? 'alert' as const : 'status' as const } : null,
      readOnly ? { key: 'readonly', content: 'الشاشة دي بتعرض مصفوفة الكود الافتراضية. الحفظ والاستثناءات بيتفعّلوا بعد نشر الـAPI (الفرع لسه ما اتدمجش).', tone: 'warning' as const, role: 'note' as const } : null,
      dirty.length > 0 ? { key: 'dirty', content: 'فيه تعديلات مش متحفظة على: ' + dirty.map(r => ROLE_LABEL[r]).join('، ') + '.', tone: 'warning' as const, role: 'status' as const } : null,
    ]} />
    <section className="card perm-roles" aria-label="أدوار الصلاحيات">
      <h3>أدوار الصلاحيات</h3>
      {/* تحت ٧٢٠px الشريط بيتقفل ورا الزرار ده — فوقها الشريط مفتوح دايمًا (الزرار مخفي بالـCSS). */}
      <button type="button" className="link perm-roles-toggle" aria-expanded={rolesOpen} aria-controls="perm-roles-list" onClick={() => setRolesOpen(o => !o)}>
        {rolesOpen ? 'إخفاء' : 'إظهار'} ({ROLES.length} أدوار{rolesWithOverrides ? ' — ' + rolesWithOverrides + ' عليهم استثناءات' : ' — كلهم زي الافتراضي'})
      </button>
      <ul id="perm-roles-list" className={rolesOpen ? 'perm-roles-list is-open' : 'perm-roles-list'}>
        {ROLES.map(r => {
          const impact = resetImpact(current[r] ?? {}, view.defaults[r] ?? {});
          return <li key={r}>
            <span className="perm-roles-name">{ROLE_LABEL[r]}</span>
            {impact.cells > 0 && canEdit
              ? <button type="button" className="link perm-reset-role" disabled={busy} onClick={() => void askReset(r)}>إرجاع دور {ROLE_LABEL[r]} للافتراضي</button>
              : <span className="hint">{impact.cells > 0 ? 'عليه استثناءات محفوظة — الإرجاع للمالك.' : 'زي الافتراضي — مفيش استثناء بيفرق.'}</span>}
          </li>;
        })}
      </ul>
    </section>
    {areas.map(area => {
      const perms = visible.filter(p => (PERMISSION_AREA[p] ?? 'أخرى') === area);
      if (!perms.length) return null;
      return <section className="card perm-area" key={area}>
        <h3>{area}</h3>
        <DataTable label={'مصفوفة الصلاحيات: ' + area}>
          <thead><tr><th className="perm-role-col">الدور</th>{perms.map(p => <th key={p} title={p}><span className="perm-name">{PERMISSION_LABELS[p]}</span><code>{p}</code>{PERMISSION_LOCKS[p] && <span className="perm-lock" role="note" id={reasonId(p)}>{'🔒 مقفولة: ' + PERMISSION_LOCKS[p]}</span>}{dead.has(p) && <span className="perm-lock perm-warn" role="note" title={PERMISSION_NO_EFFECT_REASON[p] ?? 'السيرفر مش بيقرا المفتاح ده'}>{'⛔ مش فعّال: ' + (PERMISSION_NO_EFFECT_REASON[p] ?? 'السيرفر مش بيقرا المفتاح ده')}</span>}
                  {!dead.has(p) && !PERMISSION_LOCKS[p] && PERMISSION_WARNINGS[p] && <span className="perm-lock perm-warn" role="note" title={PERMISSION_WARNINGS[p]}>⚠️ أثر جزئي: جزء من الصلاحية دي لسه مقفول بالسيرفر</span>}</th>)}</tr></thead>
          <tbody>{roles.map(r => {
            const isDefault = sameEff(current[r] ?? {}, view.defaults[r] ?? {}, view.defaults[r] ?? {});
            return <tr key={r}>
              <th scope="row" className="perm-role-col">
                <span>{ROLE_LABEL[r]}</span>
                {!isDefault && <span className="perm-changed" title="مختلف عن الافتراضي">معدّل</span>}
              </th>
              {perms.map(p => {
                // الأساس نسخة كودكس (checkbox + النطاق + ⚠️ للمفتاح نصف-المقيد)، والقيمة المعروضة فعّالة
                // (override لو موجود، وإلا افتراضي الدور) — عشان الخلية ما توريش «شغالة» لمفتاح ممنوع صريح.
                const def = view.defaults[r]?.[p] ?? null, scope = eff(current[r] ?? {}, view.defaults[r] ?? {}, p);
                const isDead = dead.has(p);
                const changed = scope !== def, locked = !!PERMISSION_LOCKS[p] || isDead, partial = !locked && !!PERMISSION_WARNINGS[p];
                // «افتراضي» بتظهر لما الخلية عليها استثناء محفوظ (زي زر الدور)، حتى لو قيمته زي الافتراضي،
                // عشان تقدر ترجّع خلية واحدة من غير ما ترجّع الدور كله.
                const hasCellOverride = p in (current[r] ?? {});
                if (isDead) return <td key={p} className="perm-cell" data-label={PERMISSION_LABELS[p]}><span className="billing-notice" role="note">مش فعّال</span></td>;
                // data-label: اسم العمود بيفضل مع الخلية في وضع الكروت على الموبايل (٨ ديسمبر ٢٠٢٦) —
                // من غيره الكارت بيبقى صناديق اختيار من غير ما تقول هي أنهي صلاحية.
                return <td key={p} data-label={PERMISSION_LABELS[p]} className={changed ? 'perm-cell changed' : 'perm-cell'}>
                  {CHECKFIELD_AREAS.has(area)
                    ? <CheckField layout="inline" ariaLabel={ROLE_LABEL[r] + ' — ' + PERMISSION_LABELS[p]} checked={!!scope} disabled={!canEdit || busy || locked}
                        reason={locked ? (PERMISSION_LOCKS[p] ?? PERMISSION_NO_EFFECT_REASON[p] ?? 'مقفولة بالسيرفر') : null}
                        onChange={next => setCell(r, p, next ? (def ?? 'all') : null)} />
                    : <label className="perm-check">
                      <input type="checkbox" checked={!!scope} disabled={!canEdit || busy || locked} aria-label={ROLE_LABEL[r] + ' — ' + PERMISSION_LABELS[p]}
                        aria-describedby={PERMISSION_LOCKS[p] ? reasonId(p) : undefined}
                        onChange={e => setCell(r, p, e.target.checked ? (def ?? 'all') : null)} />
                    </label>}
                  {partial && <span className="perm-cell-warn" role="img" aria-label="جزء من الصلاحية لسه مقفول بالسيرفر" title="جزء من الصلاحية لسه مقفول بالسيرفر">⚠️</span>}
                  {scope && <select aria-label={'نطاق ' + PERMISSION_LABELS[p] + ' لـ' + ROLE_LABEL[r]} value={scope} disabled={!canEdit || busy || locked} aria-describedby={PERMISSION_LOCKS[p] ? reasonId(p) : undefined} onChange={e => setCell(r, p, e.target.value as Scope)}>
                    {SCOPES.map(s => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}
                  </select>}
                  {canEdit && hasCellOverride && !locked && <button type="button" className="link perm-cell-default" disabled={busy} aria-label={'إرجاع ' + PERMISSION_LABELS[p] + ' لدور ' + ROLE_LABEL[r] + ' للافتراضي'} onClick={() => setCell(r, p, undefined)}>افتراضي</button>}
                </td>;
              })}
            </tr>;
          })}</tbody>
        </DataTable>
      </section>;
    })}
    {noEffect.length > 0 && <FormNotices label="مفاتيح بلا أثر" items={[{ key: 'noeffect', content: 'المفاتيح المعلّمة «مش فعّال» معلنة في العقد بس السيرفر مش بيقراها على أي مسار فعلي، فمش بتتقاس ولا بتتعدّل: ' + noEffect.map(p => PERMISSION_LABELS[p] + ' (' + p + ')').join('، ') + '.', tone: 'warning' as const, role: 'note' as const }]} />}
    <p className="hint">الافتراضي هو مصفوفة الكود نفسها؛ «معدّل» معناه إن الدور ده مختلف عن الافتراضي، و«إعادة تعيين للافتراضي» بترجّعه للمصفوفة الأصلية. الحفظ بيطبّق على الـAPI مش على الواجهة بس.{view.updated_at ? ' آخر تعديل: ' + new Date(view.updated_at).toLocaleString('ar-EG') : ''}</p>
    {confirm.node}
  </ScreenContainer>;
}
