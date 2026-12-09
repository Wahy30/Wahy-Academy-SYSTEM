import { cairoToday } from '../../shared/time';
import type { AuditEntry, HandlerTx, Tx } from '../../contracts/module';
import type { EventName, EventPayloads } from '../../contracts/events';
import { ulid } from '../../shared/ulid';
import { addDays, localDate } from '../../shared/time';
import { checkCapacity, insertSchedules, type Ctx, type Input, type Plan } from './booking';
import { generate, horizonDays, type GenSub } from './lesson-generation';

// Preparation buffer for the existing Tx interface: only operations used by booking/generation.
// Emit return values are not consumed by these operations. Actual outbox IDs are allocated by the real Tx on flush.
/**
 * ٠٢٠٧ (قرار المالك): بادئة رقم الاشتراك = `SUB/` + سنة القاهرة **وقت الإنشاء** + `/`.
 * السنة بتتغيّر مع تغيّر تاريخ القاهرة (مش UTC)، فاشتراك ٣١ ديسمبر ٢٣:٥٩ القاهرة بياخد سنة ٢٠٢٦
 * واللي بعده بدقيقة (١ يناير ٠٠:٠١) بياخد ٢٠٢٧ وتبدأ من 00001.
 */
export const subscriptionReferencePrefix = (now: Date): string => 'SUB/' + cairoToday(now).slice(0, 4) + '/';
/** التسلسل = أعلى رقم في نفس النطاق + 1، ٥ خانات. مبيتصفّرش غير مع تغيّر السنة، ومفيش إعادة استخدام. */
export const subscriptionReference = (prefix: string, max: number): string => prefix + String(max + 1).padStart(5, '0');

/** ٠٢٠٧: تصادم فهرس رقم الاشتراك (نادر — كتابة D1 متسلسلة) ← المسار بيعيد المحاولة برقم محسوب من جديد. */
export const isSubscriptionNumberRace = (e: unknown) => /UNIQUE constraint failed.*(uq_subscriptions_reference|subscriptions\.reference)/i.test(String(e));

export function bookingBuffer(target: HandlerTx) {
  const ops: (()=>void)[] = []; let writes=0, flushed=false;
  const tx: Tx = {
    actor:target.actor,
    get pending(){return writes;},
    run(sql:string,params:readonly unknown[],audit:AuditEntry){ops.push(()=>{target.run(sql,params,audit);});writes++;return tx;},
    audit(entry:AuditEntry){ops.push(()=>{target.audit(entry);});return tx;},
    assert(sql:string,params:readonly unknown[],code?:Parameters<HandlerTx['assert']>[2]){ops.push(()=>{target.assert(sql,params,code);});return tx;},
    assertAfter(sql:string,params:readonly unknown[]){ops.push(()=>{target.assertAfter(sql,params);});return tx;},
    expect(table:string,id:string,at:string){ops.push(()=>{target.expect(table,id,at);});return tx;},
    emit<N extends EventName>(name:N,payload:EventPayloads[N]){ops.push(()=>{target.emit(name,payload);});writes++;return ulid();},
    append(){throw Error('booking preparation cannot append to shared tables');},
    enqueueJob(){throw Error('booking preparation cannot enqueue jobs');},
    async commit(){throw Error('booking preparation cannot commit');},
  };
  return {tx,flush(){if(flushed)throw Error('booking buffer already flushed');flushed=true;for(const op of ops)op();}};
}

/** أثر رجعي في السجل: عدد الأيام في الماضي + السبب المكتوب (قرار أحمد 7 ديسمبر 2026). */
function backdateAudit(startDate: string, now: Date, input: Input) {
  const today = cairoToday(now);
  if (startDate >= today) return {};
  const days = Math.round((Date.parse(today) - Date.parse(startDate)) / 86400000);
  return { backdated: true, backdated_days: days, backdate_reason: String(input.backdate_reason ?? '').slice(0, 300) };
}

export async function insertSubscription(ctx: Ctx, p: Plan, money: { priceId: string | null; amount: number; currency: string }, input: Input, ignore?: readonly string[], source: 'manual' | 'import' = 'manual') {
  const { db, tx, now } = ctx;
  // مسار الاستيراد مش شاشة: مفيش خانة سبب، والرفض بيرجع 409 teacher_at_capacity زي الأول.
  const cap = await checkCapacity(ctx, p.teacherId, p.pkg.lesson_minutes * p.schedules.length, p.replaces?.teacher_id === p.teacherId ? p.replaces.id : '', input, source !== 'import');
  const subId = ulid();
  const at = now.toISOString();
  const horizon = await horizonDays(db);
  const sub: GenSub = {
    id: subId, family_id: p.familyId, child_id: p.childId, teacher_id: p.teacherId, status: 'active', start_date: p.startDate, end_date: p.endDate,
    pause_return_date: null, lessons_generated_until: null, schedule_tz: p.tz,
  };
  // نهاية الاشتراك غير شاملة: آخر يوم بيتولد فيه حصة هو اليوم اللي قبل النهاية، ومفيش توليد بعدها (D6).
  const horizonEnd = addDays(localDate(now, p.tz), horizon - 1);
  const until = p.endDate !== null && addDays(p.endDate, -1) < horizonEnd ? addDays(p.endDate, -1) : horizonEnd;
  const row = {
    child_id: p.childId, family_id: p.familyId, teacher_id: p.teacherId, package_id: p.pkg.id, price_list_id: money.priceId, agreed_amount: money.amount,
    currency: money.currency, source, status: 'active', start_date: p.startDate, end_date: p.endDate, schedule_tz: p.tz, replaces_subscription_id: p.replaces?.id ?? null,
  };
  tx.run(
    `INSERT INTO subscriptions (id, child_id, family_id, teacher_id, package_id, price_list_id, agreed_amount, currency, source, status, start_date, end_date,
       replaces_subscription_id, schedule_tz, lessons_generated_until, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?15, 'active', ?9, ?16, ?10, ?11, ?12, ?13, ?14, ?13)`,
    [subId, p.childId, p.familyId, p.teacherId, p.pkg.id, money.priceId, money.amount, money.currency, p.startDate, row.replaces_subscription_id, p.tz, until, at, tx.actor, source, p.endDate],
    { entity: 'subscriptions', entityId: subId, action: 'create', after: { ...row, capacity_override_reason_key: cap.override, capacity_override_note: cap.overrideNote, ...backdateAudit(p.startDate, now, input) } },
  );
  // ٠٢٠٧ (٩ ديسمبر ٢٠٢٦، قرار المالك): رقم الاشتراك المقروء SUB/YYYY/NNNNN — سنة القاهرة وقت الإنشاء،
  // تسلسل = أعلى رقم في نفس النطاق + 1. بيتحجز بنفس أسلوب الفواتير (insert بدون رقم ثم UPDATE جوه نفس
  // المعاملة + فهرس فريد) عشان إنشاء فاشل مبيحرقش رقم، وإنشاءين متزامنين مبيتصادموش (المسار بيعيد المحاولة).
  const prefix = subscriptionReferencePrefix(now);
  const maxRef = (await db.prepare("SELECT MAX(CAST(SUBSTR(reference, LENGTH(?1) + 1) AS INTEGER)) AS m FROM subscriptions WHERE reference LIKE ?1 || '%'").bind(prefix).first<{ m: number | null }>())?.m ?? 0;
  const reference = subscriptionReference(prefix, maxRef);
  tx.run('UPDATE subscriptions SET reference = ?2 WHERE id = ?1 AND reference IS NULL', [subId, reference], { entity: 'subscriptions', entityId: subId, action: 'update', before: { reference: null }, after: { reference } });
  const inserted = insertSchedules(tx, subId, p, at);
  // التوليد الأول في نفس الطلب — كل حصة بتتفحص لوحدها كمان (H-02). قرار أحمد: تضارب معروف وقت الإنشاء/التغيير ← 409 (strict)،
  // مش تضارب متسجل — lesson_conflicts للتوليد بالـ Cron والرجوع من الإيقاف بس.
  await generate(db, tx, sub, inserted, p.pkg.lesson_minutes, now, horizon, { ignore, strict: true });
  if (cap.crossed) tx.emit('teacher.nearCapacity', { teacherId: p.teacherId, usedMinutes: cap.total, maxMinutes: cap.max });
  return { subId, capacity: cap.view };
}
