// Config Management API (registered class-2 settings only). Ahmed, 29 Nov 2026: the administration sets
// discount limits and the sibling discount from settings. Owner and admin only; every change needs a reason
// and lands in settings_change_history (append-only) through stageConfigChange.
import { ApiError, type Authorization } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { Tx } from '../../contracts/module';
import { CONFIG_GROUPS, CONFIG_REGISTRY, type ConfigGroup } from '../../config/registry';
import { resolveConfigValue } from '../../config/read';
import { isConfigValue } from '../../config/registry';
import { ulid } from '../../shared/ulid';
import { stageConfigChange } from './settings-history';

/** QA-I30: keys only the owner may change (the permission matrix says owner-only); an admin gets 403. */
const OWNER_ONLY_KEYS: readonly string[] = ['finance.invoice_discount_owner_cap_bps', 'general.backup_drive_enabled', 'general.backup_every_days', 'general.backup_keep_count']; // مفاتيح النسخ الاحتياطي للمالك بس (قاعدة المراجعة س١)
// 7 ديسمبر 2026 (QA المحاسب): المفاتيح المنطقية (bool) زي finance.refunds_enabled بقت إعدادات مسجلة
// قابلة للقراءة والتعديل زي مفاتيح int — قبل كده كانت مستبعدة فالمفتاح مالوش أي مسار إداري.
const EDITABLE = CONFIG_REGISTRY.filter((d) => d.class === 2 && (d.type === 'int' || d.type === 'bool'));
function requireAdmin(auth: Authorization | null | undefined) {
  const p = auth?.principal;
  if (!auth || !p || p.kind !== 'user' || (p.role !== 'owner' && p.role !== 'admin') || auth.scope !== 'all') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
}
export async function listConfig(db: D1Database, auth: Authorization | null | undefined, group: string | undefined) {
  requireAdmin(auth);
  if (group !== undefined && !(CONFIG_GROUPS as readonly string[]).includes(group)) throw new ApiError('validation', REASON_TEXT.field_unknown, 'field_unknown', 'group');
  const defs = EDITABLE.filter((d) => group === undefined || d.group === (group as ConfigGroup));
  const stored = defs.length ? (await db.prepare('SELECT key,value_json FROM settings WHERE deleted_at IS NULL AND key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(defs.map((d) => d.key))).all<{ key: string; value_json: string }>()).results : [];
  const raw = new Map(stored.map((r) => [r.key, r.value_json]));
  // ٩ ديسمبر ٢٠٢٦ — عيب الستيدج: صف واحد `value_json` بتاعته مش قابلة للتحليل كان بيوقّع الجروب كله،
  // ومفتاح bool واحد كان بيوقّع الشاشة لأن الرد مكانش بيقول نوعه. القاعدة الجديدة:
  // **صف بايظ ميكسرش المجموعة** — بيرجع على الافتراضي واسمه بيتسجل في `invalid_keys` (تحذير، مش خطأ).
  const invalid_keys: string[] = [];
  const readOne = (d: (typeof defs)[number]) => {
    const rawValue = raw.get(d.key) ?? null;
    if (rawValue !== null) {
      try { if (isConfigValue(d, JSON.parse(rawValue))) return { value: resolveConfigValue(d, rawValue), invalid: false }; }
      catch { /* قيمة مش JSON أو نوع غلط — تحت */ }
      invalid_keys.push(d.key);
    }
    return { value: resolveConfigValue(d, null), invalid: rawValue !== null };
  };
  return {
    // حدود int بس؛ bool/enum/string_list ملهاش min/max (7 ديسمبر 2026: أول مفتاح bool في finance).
    // النوع بيتبعت مع كل بند عشان العميل يفرّق بدل ما يفترض إن كله أرقام.
    settings: defs.map((d) => { const r = readOne(d); return { key: d.key, group: d.group, type: d.type, ...(d.type === 'int' ? { min: d.min, max: d.max } : {}), default: d.default, value: r.value, customized: raw.has(d.key) }; }),
    invalid_keys,
  };
}
/** PATCH body: { value, expected_value, reason }. expected_value is the value the screen showed (optimistic check). */
export async function setConfig(db: D1Database, tx: Tx, auth: Authorization | null | undefined, key: string, input: Record<string, unknown>, now: Date) {
  requireAdmin(auth);
  const keys = Object.keys(input);
  if (keys.length !== 3 || !['value', 'expected_value', 'reason'].every((k) => keys.includes(k))) throw new ApiError('validation', REASON_TEXT.field_required, 'field_required');
  const d = EDITABLE.find((x) => x.key === key);
  if (!d) throw new ApiError('not_found', REASON_TEXT.field_unknown, 'field_unknown', 'key');
  if (OWNER_ONLY_KEYS.includes(key) && (auth!.principal as { role?: string }).role !== 'owner') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const current = await db.prepare('SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL').bind(key).first<{ value_json: string }>();
  if (resolveConfigValue(d, current?.value_json ?? null) !== input.expected_value) throw new ApiError('conflict', 'setting changed; reload', 'record_changed');
  const ADMIN_CAP = 'finance.invoice_discount_cap_bps', OWNER_CAP = 'finance.invoice_discount_owner_cap_bps';
  const isCapWrite = (key === ADMIN_CAP || key === OWNER_CAP) && typeof input.value === 'number';
  let otherStored: { id: string; value_json: string; updated_at: string; deleted_at: string | null } | null = null;
  if (isCapWrite) {
    // Accountant decision Q7: the owner cap can never be below the admin cap, whichever of the two is being changed.
    const other = key === ADMIN_CAP ? OWNER_CAP : ADMIN_CAP, od = EDITABLE.find((x) => x.key === other)!;
    otherStored = await db.prepare('SELECT id,value_json,updated_at,deleted_at FROM settings WHERE key=?1').bind(other).first<{ id: string; value_json: string; updated_at: string; deleted_at: string | null }>();
    const otherValue = Number(resolveConfigValue(od, otherStored && otherStored.deleted_at === null ? otherStored.value_json : null));
    const [admin, owner] = (key === ADMIN_CAP ? [input.value, otherValue] : [otherValue, input.value]) as [number, number];
    if (owner < admin) throw new ApiError('validation', 'حد المالك أصغر من حد الإدارة. خلّي حد المالك أكبر من حد الإدارة أو يساويه.', 'field_invalid_format', 'owner_limit');
  }
  const h = await stageConfigChange(db, tx, { id: ulid(), key, newValue: input.value, reason: input.reason, now });
  if (isCapWrite) {
    // Codex P2: the counterpart cap is guarded at commit time too (raw state, including absent/deleted), otherwise two
    // concurrent updates can each pass against the old counterpart and persist owner < admin.
    const other = key === ADMIN_CAP ? OWNER_CAP : ADMIN_CAP;
    if (otherStored) tx.assert('SELECT 1 FROM settings WHERE key=?1 AND id=?2 AND value_json=?3 AND updated_at=?4 AND deleted_at IS ?5', [other, otherStored.id, otherStored.value_json, otherStored.updated_at, otherStored.deleted_at]);
    else tx.assert('SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key=?1)', [other]);
  }
  await tx.commit();
  return { key, value: input.value, changed_at: h.changed_at };
}
