// بند التشديد ٢: سجل كبت الـ opt-out بالـ hash. بيعيش بعد إخفاء الهوية، فكارت جديد بنفس الرقم/الإيميل
// بيبدأ ممنوع (الأشد أمانًا)، ومبيتكتبش فيه أي بيانات مقروءة — sha256 للتطبيع القياسي بس.
import type { Tx } from '../../contracts/module';

// handlers بتوصل HandlerTx (من غير commit) — الاكتفاء بالجزء المشترك.
type TxLike = Pick<Tx, 'run' | 'actor'>;
import { normalizeEmail, normalizePhoneForMeta } from '../../integrations/meta-capi';
import { normalizePhone } from '../../shared/phone';
import { hmacSha256Hex, sha256Hex } from '../../shared/crypto';
import { ulid } from '../../shared/ulid';

export type OptOutChannel = 'messages' | 'ads';

interface Identity {
  kind: 'phone' | 'email';
  hash: string;
}

/** أرقام بأي رسم (مشرقية/فارسية/عريضة) ← ASCII، وعلامات الاتجاه والصفر العريض بتتشال. */
const foldDigits = (v: string) =>
  v
    .replace(/[‎‏‪-‮﻿]/g, '')
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10));

/** تطبيع إيميل سجل الكبت (الأشد لصالح التعرف على نفس الشخص، قرار قابل للعكس لحد قرار المالك):
 * NFKC + شيل علامات صفرية العرض + إزالة +tag لكل النطاقات + إزالة النقط لجيميل/googlemail فقط.
 * التطبيع ده خاص بالكبت — تطبيع ميتا للإعلانات زي ما هو عشان مطابقة الجمهور. */
function canonicalEmailForSuppression(email: string | null | undefined): string | null {
  const folded = foldDigits((email ?? '').normalize('NFKC')).replace(/[​‌‍﻿]/g, '');
  const e = normalizeEmail(folded);
  if (!e) return null;
  const at = e.lastIndexOf('@');
  let local = e.slice(0, at);
  const domain = e.slice(at + 1).replace(/\.+$/, '');
  local = local.split('+')[0]!;
  if (domain === 'gmail.com' || domain === 'googlemail.com') { local = local.replace(/\./g, ''); return local ? `${local}@gmail.com` : null; }
  return local ? `${local}@${domain}` : null;
}

/** تطبيع رقم سجل الكبت: نفس مُطبّع مسار الإنشاء المشترك (normalizePhone — E.164 بلا +) عشان
 * الاتفاق بين المسارين بالبناء (مصر المحلي 01x وصفر الـ trunk وطيّ الأرقام كلها جواه).
 * رقم مرفوض من المُطبّع = غير قابل للتجزئة (بيتعدّ في عداد unhashable بتاع الملء). */
function canonicalPhoneForSuppression(raw: string | null | undefined): string | null {
  const v = foldDigits(raw ?? '').trim();
  if (!v) return null;
  try {
    return normalizePhone(v).slice(1);
  } catch {
    return null;
  }
}

/** بحث مزدوج (الافتراضي الأشد — قرار تصميم قابل للعكس لحد قرار المالك): التطبيع اتشدد في جزء ٨،
 * وصفوف اتكتبت بكود أقدم (خصوصًا كبت إخفاء الهوية اللي ميتعادش حسابه من كارت مخفي) لازم تفضل مطابقة.
 * البحث والرفع بيغطوا الهاش القديم والجديد؛ الكتابة بالتطبيع الجديد بس. */
export async function suppressionMatchIdentities(input: { email?: string | null; phones?: readonly (string | null)[] }): Promise<Identity[]> {
  const out = await suppressionIdentities(input);
  const seen = new Set(out.map((i) => `${i.kind}:${i.hash}`));
  if (pepper) { // صفوف اتكتبت قبل ضبط الـ pepper (sha256 سادة لنفس الصيغة القانونية) لسه مطابقة
    const ce = canonicalEmailForSuppression(input.email ?? null);
    if (ce) { const h = await sha256Hex(ce); if (!seen.has(`email:${h}`)) { out.push({ kind: 'email', hash: h }); seen.add(`email:${h}`); } }
    for (const raw of input.phones ?? []) { const cp = canonicalPhoneForSuppression(raw); if (cp) { const h = await sha256Hex(cp); if (!seen.has(`phone:${h}`)) { out.push({ kind: 'phone', hash: h }); seen.add(`phone:${h}`); } } }
  }
  const legacyEmail = normalizeEmail(foldDigits(input.email ?? '').normalize('NFKC').replace(/[​‌‍﻿]/g, '') || null);
  if (legacyEmail) {
    const hash = await sha256Hex(legacyEmail);
    if (!seen.has(`email:${hash}`)) { out.push({ kind: 'email', hash }); seen.add(`email:${hash}`); }
  }
  for (const raw of input.phones ?? []) {
    const lp = normalizePhoneForMeta(foldDigits(raw ?? ''));
    if (lp) {
      const hash = await sha256Hex(lp);
      if (!seen.has(`phone:${hash}`)) { out.push({ kind: 'phone', hash }); seen.add(`phone:${hash}`); }
    }
  }
  return out;
}

/** P10: pepper هاش الكبت (secret الـ Worker SUPPRESSION_PEPPER، base64). متضبط = الكتابة بـ HMAC-SHA256("v1|kind|canonical")؛ مش متضبط = sha256 سادة زي الأول.
 * فقدان الـ pepper = فقدان مطابقة الصفوف المفتاحية — لازم نسخة احتياطية عند المالك (runbook). البحث بيغطي دايمًا الهاش القديم كمان. */
let pepper: string | undefined;
export function setSuppressionPepper(p: string | undefined) {
  if (p === undefined || p === '') { pepper = undefined; return; }
  let bytes = 0;
  try { bytes = atob(p).length; } catch { /* غلط */ }
  if (bytes < 32) throw new Error('SUPPRESSION_PEPPER موجود بس مش base64 صالح ٣٢ بايت على الأقل'); // فشل صريح بدل رجوع صامت يخلط الجدول
  pepper = p;
}
const keyedHash = (kind: 'email' | 'phone', canonical: string) => (pepper ? hmacSha256Hex(pepper, `v1|${kind}|${canonical}`) : sha256Hex(canonical));
/** هويات الأسرة بصيغة الـ hash (رقم → phone، إيميل → email). المدخل الخام مبيتحفظش. */
export async function suppressionIdentities(input: { email?: string | null; phones?: readonly (string | null)[] }): Promise<Identity[]> {
  const out: Identity[] = [];
  const e = canonicalEmailForSuppression(input.email ?? null);
  if (e) out.push({ kind: 'email', hash: await keyedHash('email', e) });
  for (const raw of input.phones ?? []) {
    const p = canonicalPhoneForSuppression(raw);
    if (p) out.push({ kind: 'phone', hash: await keyedHash('phone', p) });
  }
  return out;
}

/** كتابة الكبت (idempotent لكل channel+identity). مفيش قيم شخصية في الـ audit — الـ hash بس. */
export function writeSuppression(tx: TxLike, channel: OptOutChannel, ids: readonly Identity[], familyId: string | null, at: string, reason: 'opt_out' | 'erasure' = 'opt_out') {
  for (const idn of ids) {
    const rowId = ulid();
    tx.run(
      `INSERT INTO opt_out_suppression (id, channel, identity_kind, identity_hash, family_id, reason, created_at, created_by)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT (channel, identity_kind, identity_hash) DO UPDATE SET lifted_at = NULL,
         reason = CASE WHEN opt_out_suppression.reason = 'erasure' THEN 'erasure' ELSE excluded.reason END`,
      [rowId, channel, idn.kind, idn.hash, familyId, reason, at, tx.actor],
      { entity: 'opt_out_suppression', entityId: rowId, action: 'suppress', after: { channel, identity_kind: idn.kind, identity_hash: idn.hash, family_id: familyId, reason_requested: reason, note: 'صف erasure موجود بيفضل erasure مهما كان المطلوب' } },
    );
  }
}

/** هل أي هوية من دي مكبوتة للقناة دي؟ (صف نشط = مرفوع الكبت؟ لأ) */
export async function isSuppressed(db: D1Database, channel: OptOutChannel, ids: readonly Identity[]): Promise<boolean> {
  if (!ids.length) return false;
  const hashes = ids.map((i) => i.hash);
  const hit = await db
    .prepare(`SELECT 1 FROM opt_out_suppression WHERE channel = ?1 AND lifted_at IS NULL AND identity_hash IN (SELECT value FROM json_each(?2)) LIMIT 1`)
    .bind(channel, JSON.stringify(hashes))
    .first();
  return !!hit;
}

/** رفع الكبت عند رجوع الموافقة بدليل — بيتسجل الرفع بنفس الدليل ومين رفع.
 * الافتراضي الأأمن لحد قرار المالك: صف سببه إخفاء هوية (erasure) ميترفعش من الـ API نهائيًا —
 * إعادة اشتراك شخص اتخفى محتاجة مسار موافقة مخصوص (مش موجود لسه)، مش رفع من كارت جديد. */
export async function liftSuppression(db: D1Database, tx: TxLike, channel: OptOutChannel, ids: readonly Identity[], evidence: string, at: string) {
  if (!ids.length) return;
  const hashes = JSON.stringify(ids.map((i) => i.hash));
  // العدد الفعلي اللي هيترفع (مش المطلوب) بيتسجل في الـ audit — صفوف erasure ومرفوعة سابقًا مش بتتعدّ.
  const actual = (
    await db
      .prepare(`SELECT COUNT(*) AS n FROM opt_out_suppression WHERE channel = ?1 AND lifted_at IS NULL AND reason <> 'erasure' AND identity_hash IN (SELECT value FROM json_each(?2))`)
      .bind(channel, hashes)
      .first<{ n: number }>()
  )!.n;
  tx.run(
    `UPDATE opt_out_suppression SET lifted_at = ?2, evidence = ?3, lifted_by = ?5 WHERE channel = ?1 AND lifted_at IS NULL AND reason <> 'erasure' AND identity_hash IN (SELECT value FROM json_each(?4))`,
    [channel, at, evidence, hashes, tx.actor],
    { entity: 'opt_out_suppression', entityId: ids[0]!.hash, action: 'lift', after: { channel, requested: ids.length, lifted: actual, evidence } },
  );
}

/** هويات الكروت (إيميل + كل الأرقام النشطة) بصيغة الكتابة. بتتستخدم لما كارت بيورّث علم كبت: كل هوياته لازم تتكتب. */
export async function cardSuppressionIdentities(db: D1Database, familyIds: readonly string[], extra?: { email?: string | null; phones?: readonly (string | null)[] }): Promise<Identity[]> {
  const emails: (string | null)[] = [extra?.email ?? null];
  const phones: (string | null)[] = [...(extra?.phones ?? [])];
  for (const fid of familyIds) {
    const f = await db.prepare('SELECT email FROM families WHERE id = ?1').bind(fid).first<{ email: string | null }>();
    emails.push(f?.email ?? null);
    const rows = (await db.prepare('SELECT phone_e164 FROM family_contacts WHERE family_id = ?1 AND phone_e164 IS NOT NULL').bind(fid).all<{ phone_e164: string }>()).results;
    for (const r of rows) phones.push(r.phone_e164);
  }
  const out: Identity[] = [];
  const seen = new Set<string>();
  const add = (list: Identity[]) => { for (const i of list) { const k = `${i.kind}:${i.hash}`; if (!seen.has(k)) { seen.add(k); out.push(i); } } };
  for (const e of emails) add(await suppressionIdentities({ email: e }));
  add(await suppressionIdentities({ phones }));
  return out;
}
