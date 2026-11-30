// المرحلة ٤ — دفعة PayPal أكدها PayPal نفسه (paylinks قرت حالة الفاتورة عندهم) ← «طلب دفعة» pending في billing.
// ده مسار docs/PAYMENT-GATEWAY-EXTENSION.md §٢ بالخيار A (Q32): **مراجعة بشرية** — المالك/الإدارة بيأكد أو يرفض من شاشة طلبات الدفع
// بنفس فحوص التأكيد الذرية الموجودة. مفيش تسجيل دفعة مباشر هنا، ومفيش `payment.recorded` لطلب لسه pending.
// - الفاعل `service:gateway_paypal` (مبدأ مخصص للبوابة — ميقدرش يقرر، ومش توكن خدمة عادي).
// - مفتاح الـ idempotency ورقم العملية UUID v4 ثابتين مشتقين من (اللينك، رقم عملية PayPal) ← نفس الحدث لو اتعاد مبيعملش طلب تاني.
// - لو الفاتورة مبقتش تقبل الدفعة (اتدفعت يدوي في نفس الوقت مثلًا) ← مبنكتبش حاجة، وبنعمل تنبيه للإدارة تراجع (مفيش فلوس بتضيع في صمت).
import { ApiError } from '../../contracts/api';
import type { EventHandler } from '../../contracts/module';
import { cairoToday } from '../../shared/time';
import { ulid } from '../../shared/ulid';
import { systemAlertStatements } from '../../worker/alerts';
import { mergePath } from '../families/queries';
import { checkPayment, guardRequestIdentity, paymentIdentity, type Ctx } from './service';
import { sha256 } from './validation';

export const GATEWAY_REQUEST_ACTOR = 'service:gateway_paypal';

/** UUID v4 ثابت من نص (نفس المدخل = نفس الـ UUID) — شكل المفتاح اللي billing بتقبله. */
export async function stableUuid(seed: string): Promise<string> {
  const h = (await sha256('billing:gateway:' + seed)).slice(0, 32).split('');
  h[12] = '4';
  h[16] = '89ab'[parseInt(h[16]!, 16) & 3]!;
  const s = h.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
}

export const onPaylinkPaid: EventHandler<'paylink.paid'> = async (e, { env, tx, now }) => {
  const { linkId, invoiceId, amountMinor, currency, providerTxnId } = e.payload;
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || currency !== 'USD' || typeof providerTxnId !== 'string') return;
  const db = env.DB;
  const path = await mergePath(db, e.payload.familyId);
  const familyId = path[path.length - 1]!;
  const idempotency_key = await stableUuid('paylink:' + linkId), txn_ref = await stableUuid('paypal:txn:' + providerTxnId);
  const v = { family_id: familyId, amount: amountMinor, currency: 'USD' as const, paid_at: new Date(Math.floor(now.getTime() / 1000) * 1000).toISOString(), idempotency_key, txn_ref, allocations: [{ invoice_id: invoiceId, amount: amountMinor }] };
  const { key, ref } = await paymentIdentity(v);
  // الحدث اتعاد ← الطلب موجود بالفعل.
  if (await db.prepare('SELECT 1 FROM payment_requests WHERE idempotency_key_hash = ?1 OR txn_ref_hash = ?2').bind(key, ref).first()) return;
  const alert = async (title: string) => {
    await db.batch(systemAlertStatements(db, { dedupeKey: 'paylink_review:' + linkId, title, actor: tx.actor, now }))
      .catch(() => console.error('paylink review alert failed'));
  };
  if (await db.prepare('SELECT 1 FROM payments WHERE idempotency_key_hash = ?1 OR txn_ref_hash = ?2').bind(key, ref).first()) return;
  // checkPayment بيستخدم db/tx/now بس (مفيش صلاحية مستخدم هنا — البوابة بتعمل طلب، مبتسجلش دفعة).
  const ctx = { db, tx, now, auth: null } as unknown as Ctx;
  try {
    await guardRequestIdentity(ctx, key, ref);
    await checkPayment(ctx, v);
  } catch (err) {
    if (err instanceof ApiError && (err.code === 'conflict' || err.code === 'validation')) {
      await alert(`دفعة PayPal (${(amountMinor / 100).toFixed(2)} USD) وصلت بس الفاتورة مبقتش تقبلها (اتدفعت أو اتغيرت) — راجع الأسرة وقرر تسجيلها يدوي أو ترجيعها من PayPal (${cairoToday(now)})`);
      return;
    }
    throw err;
  }
  const fingerprint = (await paymentIdentity(v)).fingerprint;
  const id = ulid(), at = now.toISOString();
  tx.run("INSERT INTO payment_requests(id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,status,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,'pending',?9,?10,?9)",
    [id, familyId, amountMinor, 'USD', v.paid_at, key, fingerprint, ref, at, GATEWAY_REQUEST_ACTOR],
    { entity: 'payment_requests', entityId: id, action: 'create', after: { family_id: familyId, amount: amountMinor, currency: 'USD', paid_at: v.paid_at, status: 'pending', source: 'paypal_link', link_id: linkId } });
  const aid = ulid();
  tx.run('INSERT INTO payment_request_allocations(id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?6)',
    [aid, id, invoiceId, 'USD', amountMinor, at, GATEWAY_REQUEST_ACTOR],
    { entity: 'payment_request_allocations', entityId: aid, action: 'create', after: { request_id: id, invoice_id: invoiceId, currency: 'USD', amount: amountMinor } });
  await alert(`دفعة PayPal (${(amountMinor / 100).toFixed(2)} USD) مستنية تأكيدك في «طلبات الدفع»`);
};
