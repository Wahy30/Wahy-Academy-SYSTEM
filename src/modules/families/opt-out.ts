// بند التشديد ٢: سجل كبت الـ opt-out بالـ hash. بيعيش بعد إخفاء الهوية، فكارت جديد بنفس الرقم/الإيميل
// بيبدأ ممنوع (الأشد أمانًا)، ومبيتكتبش فيه أي بيانات مقروءة — sha256 للتطبيع القياسي بس.
import type { Tx } from '../../contracts/module';

// handlers بتوصل HandlerTx (من غير commit) — الاكتفاء بالجزء المشترك.
type TxLike = Pick<Tx, 'run' | 'actor'>;
import { normalizeEmail, normalizePhoneForMeta } from '../../integrations/meta-capi';
import { sha256Hex } from '../../shared/crypto';
import { ulid } from '../../shared/ulid';

export type OptOutChannel = 'messages' | 'ads';

interface Identity {
  kind: 'phone' | 'email';
  hash: string;
}

/** هويات الأسرة بصيغة الـ hash (رقم → phone، إيميل → email). المدخل الخام مبيتحفظش. */
export async function suppressionIdentities(input: { email?: string | null; phones?: readonly (string | null)[] }): Promise<Identity[]> {
  const out: Identity[] = [];
  const e = normalizeEmail(input.email ?? null);
  if (e) out.push({ kind: 'email', hash: await sha256Hex(e) });
  for (const raw of input.phones ?? []) {
    const p = normalizePhoneForMeta(raw);
    if (p) out.push({ kind: 'phone', hash: await sha256Hex(p) });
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
