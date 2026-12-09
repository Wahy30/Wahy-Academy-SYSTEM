// شاشة صلاحيات الأدوار (طلب أحمد 6 ديسمبر 2026): مصفوفة contracts/permissions.ts هي الافتراضي،
// وأي تعديل من الشاشة بيتخزن كاستثناءات على المصفوفة دي في جدول settings (مفتاح واحد، JSON).
// الصلاحيات الفعلية بتتطبق في authorize() على كل طلب، والـ /auth/me بيرجّع الفعلي مش الافتراضي.
import { ApiError, type Principal } from '../../contracts/api';
import { isPermission, PERMISSIONS, PERMISSION_LOCKS, ROLE_GRANTS, type Permission, type Scope } from '../../contracts/permissions';
import type { RouteHandler } from '../../contracts/module';
import { ROLES, type Role } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { commitStage, invalid } from '../imports/common';

export const ROLE_PERMISSION_SETTING = 'role_permissions';
export type Grants = Partial<Record<Permission, Scope>>;
/** استثناءات مخزنة: scope أو null (ممنوع صريح). الدور اللي مالوش استثناءات بيمشي على الافتراضي. */
export type Overrides = Partial<Record<Role, Record<string, Scope | null>>>;
export type RolePermissionsView = {
  roles: Role[]; permissions: Permission[]; defaults: Record<Role, Grants>;
  grants: Record<Role, Grants>; overrides: Overrides; updated_at: string | null; updated_by: string | null;
};

const SCOPES: Scope[] = ['all', 'own', 'team', 'active_only'];
const isRole = (x: unknown): x is Role => typeof x === 'string' && (ROLES as readonly string[]).includes(x);

/** الاستثناءات المخزنة. أي شكل غريب بيتجاهل (فشل مغلق: الافتراضي هو اللي بيمشي). */
export async function readOverrides(db: D1Database): Promise<Overrides> {
  const row = await db.prepare('SELECT value_json FROM settings WHERE key = ?1 AND deleted_at IS NULL')
    .bind(ROLE_PERMISSION_SETTING).first<{ value_json: string }>();
  if (!row) return {};
  try {
    const parsed: unknown = JSON.parse(row.value_json);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Overrides = {};
    for (const [role, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!isRole(role) || !value || typeof value !== 'object') continue;
      const entries: Record<string, Scope | null> = {};
      for (const [key, scope] of Object.entries(value as Record<string, unknown>)) {
        if (!isPermission(key)) continue;
        if (scope === null) entries[key] = null;
        else if (typeof scope === 'string' && (SCOPES as string[]).includes(scope)) entries[key] = scope as Scope;
      }
      out[role] = entries;
    }
    return out;
  } catch { return {}; }
}

/** الافتراضي + الاستثناءات = اللي بيتطبق فعلًا. */
export function effectiveGrants(role: Role, overrides: Overrides): Grants {
  const base: Grants = { ...ROLE_GRANTS[role] };
  for (const [key, scope] of Object.entries(overrides[role] ?? {})) {
    if (!isPermission(key)) continue;
    if (scope === null) delete base[key];
    else base[key] = scope;
  }
  return base;
}

// كاش قصير داخل الـ isolate: authorize() بتتنادى على كل طلب، ومش عايزين قراءة D1 لكل طلب.
// أي كتابة من الشاشة بتفضّي الكاش في نفس الـ isolate، وأي isolate تاني بيمسك التغيير خلال ثواني.
let cache: { at: number; overrides: Overrides } | null = null;
const CACHE_MS = 15_000;
export const forgetOverrides = () => { cache = null; };
export async function resolveOverrides(db: D1Database): Promise<Overrides> {
  const now = Date.now();
  if (cache && now - cache.at < CACHE_MS) return cache.overrides;
  const overrides = await readOverrides(db);
  cache = { at: now, overrides };
  return overrides;
}
/** الصلاحيات الفعلية لدور — اللي بيروح للـ principal ومنه لـ authorize(). */
export async function resolveGrants(db: D1Database, role: Role): Promise<Grants> {
  return effectiveGrants(role, await resolveOverrides(db));
}

async function readRow(db: D1Database) {
  return db.prepare('SELECT value_json, updated_at, created_by FROM settings WHERE key = ?1 AND deleted_at IS NULL')
    .bind(ROLE_PERMISSION_SETTING).first<{ value_json: string; updated_at: string; created_by: string | null }>();
}

const view = async (db: D1Database): Promise<RolePermissionsView> => {
  const overrides = await readOverrides(db);
  const row = await readRow(db);
  const grants = Object.fromEntries(ROLES.map(role => [role, effectiveGrants(role, overrides)])) as Record<Role, Grants>;
  return { roles: [...ROLES], permissions: [...PERMISSIONS], defaults: ROLE_GRANTS as Record<Role, Grants>, grants, overrides, updated_at: row?.updated_at ?? null, updated_by: row?.created_by ?? null };
};

const ownerOnly = (principal: Principal | null | undefined) => {
  if (!principal || principal.kind !== 'user' || principal.role !== 'owner') throw new ApiError('forbidden', 'role permissions are owner-only', 'not_permitted');
};

/** المالك مينفعش يشيل من نفسه users.manage: الشاشة والـ API الاتنين بيقفلوا عليه، ومفيش رجوع من الشاشة. */
export function ownerLockoutError(role: Role, grants: Record<string, Scope | null>): ApiError | null {
  if (role !== 'owner') return null;
  const scope = grants['users.manage'];
  if (scope !== undefined && scope !== 'all') return new ApiError('validation', 'مينفعش تشيل صلاحية إدارة المستخدمين من المالك لأن ده هيقفل الشاشة على نفسك. سيبها للمالك.', 'field_invalid_format', 'grants');
  // منع صريح (null) على أي صلاحية أساسية للمالك = الشاشة تتقفل على المالك نفسه (حصلت فعلًا على ستيدج 5 ديسمبر).
  const core = Object.keys(ROLE_GRANTS.owner as Record<string, Scope | null>).filter((key) => grants[key] === null);
  if (core.length) return new ApiError('validation', 'مينفعش تشيل صلاحية ' + core[0] + ' من المالك — ده هيقفل الشاشة على نفسك', 'field_invalid_format', 'grants');
  return null;
}

/**
 * مفاتيح PERMISSION_LOCKS مقفولة بسياسة دور ثابتة في السيرفر أضيق من المصفوفة، فأي تعديل عليها من الشاشة
 * ملوش أثر — عشان كده بيترفض صراحة (حتى من المالك) برسالة واضحة وكود permission_locked بدل 403 صامت.
 */
export function assertNoLockedKeys(grants: Record<string, Scope | null>): void {
  const locked = Object.keys(grants).filter((k): k is Permission => isPermission(k) && !!PERMISSION_LOCKS[k]);
  if (locked.length) {
    throw new ApiError(
      'forbidden',
      'مفاتيح مقفولة بسياسة ثابتة في السيرفر وتعديلها من الشاشة ملوش أثر: ' + locked.map(k => k + ' (' + PERMISSION_LOCKS[k] + ')').join('، '),
      'permission_locked',
    );
  }
}

/** GET /api/permissions/roles — المصفوفة الافتراضية والفعّالة لكل دور. */
export const rolePermissionsGet: RouteHandler = async c => {
  ownerOnly(c.var.principal);
  return c.json(await view(c.env.DB));
};

const roleParam = (c: Parameters<RouteHandler>[0]): Role => {
  const role = c.req.param('role');
  if (!isRole(role)) throw invalid('field_invalid_format');
  return role;
};

/** PATCH /api/permissions/roles/:role — بيحفظ الاستثناءات للدور ده (scope أو null للمنع). */
export const rolePermissionsPut: RouteHandler = async c => {
  ownerOnly(c.var.principal);
  const role = roleParam(c);
  const body = (await c.req.json().catch(() => null)) as { grants?: Record<string, unknown> } | null;
  const grants = body?.grants;
  if (!grants || typeof grants !== 'object' || Array.isArray(grants)) throw invalid('field_invalid_format');
  const clean: Record<string, Scope | null> = {};
  for (const [key, value] of Object.entries(grants)) {
    if (!isPermission(key)) throw invalid('field_invalid_format');
    if (value === null) clean[key] = null;
    else if (typeof value === 'string' && (SCOPES as string[]).includes(value)) clean[key] = value as Scope;
    else throw invalid('field_invalid_format');
  }
  const lockout = ownerLockoutError(role, clean);
  if (lockout) throw lockout;
  assertNoLockedKeys(clean);
  const before = await readOverrides(c.env.DB);
  const after: Overrides = { ...before, [role]: clean };
  const at = new Date().toISOString(), tx = c.var.tx;
  tx.run('INSERT INTO settings(id,key,value_json,created_at,created_by,updated_at,deleted_at) VALUES(?1,?2,?3,?4,?5,?4,NULL) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at,deleted_at=NULL',
    [ulid(), ROLE_PERMISSION_SETTING, JSON.stringify(after), at, tx.actor],
    { entity: 'settings', entityId: ROLE_PERMISSION_SETTING + ':' + role, action: 'update', before: before[role] ?? {}, after: clean });
  await commitStage(tx);
  forgetOverrides();
  return c.json(await view(c.env.DB));
};

/** POST /api/permissions/roles/:role/reset — بيرجّع الدور للمصفوفة الافتراضية. */
export const rolePermissionsReset: RouteHandler = async c => {
  ownerOnly(c.var.principal);
  const role = roleParam(c);
  const before = await readOverrides(c.env.DB);
  const after: Overrides = { ...before };
  delete after[role];
  const at = new Date().toISOString(), tx = c.var.tx;
  tx.run('INSERT INTO settings(id,key,value_json,created_at,created_by,updated_at,deleted_at) VALUES(?1,?2,?3,?4,?5,?4,NULL) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at,deleted_at=NULL',
    [ulid(), ROLE_PERMISSION_SETTING, JSON.stringify(after), at, tx.actor],
    { entity: 'settings', entityId: ROLE_PERMISSION_SETTING, action: 'update', before: before[role] ?? {}, after: {} });
  await commitStage(tx);
  forgetOverrides();
  return c.json(await view(c.env.DB));
};
