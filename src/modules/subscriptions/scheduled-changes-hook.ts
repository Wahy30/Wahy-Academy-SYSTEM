// تطبيق التغييرات المجدولة: الـ sweep بيدوّر على الصفوف المستحقة وبيشغّل **نفس** دوال change/stop
// بتاريخ السريان المسجل. الـcommit في الآخر مرة واحدة (deferCommit)، والأثر بيحمل إن التغيير كان مجدول.
import type { PeriodicHook, Tx } from '../../contracts/module';
import type { Authorization } from '../../contracts/api';
import type { Ctx, Input } from './booking';
import { applyDueScheduledChanges } from './scheduled-changes';
import { change, stop } from './service';

/** نفس شكل SYSTEM_AUTH المستخدم في مسارات الخدمة (families/phase2.ts). */
const SYSTEM_AUTH = { principal: { kind: 'service', tokenId: 'scheduler', scopes: [] }, permission: 'subscriptions.write', scope: 'all' } as unknown as Authorization;

export const scheduledChangesCheck: PeriodicHook = async ({ env, tx, now }) => {
  await applyDueScheduledChanges(
    env.DB,
    tx,
    now,
    async (row, payload, effective) => {
      const ctx: Ctx = {
        db: env.DB,
        // HandlerTx مالوش commit (الـhook بيكومّت)، وdeferCommit بيمنع أي محاولة commit جوه الدالة.
        tx: tx as unknown as Tx,
        now,
        auth: SYSTEM_AUTH,
        deferCommit: true,
        scheduledChange: { id: row.id, by: row.created_by, at: row.created_at, effectiveDate: effective },
      };
      const input: Input = { ...payload, effective_date: effective };
      const out = row.kind === 'stop' ? await stop(ctx, row.subscription_id, input) : await change(ctx, row.subscription_id, input);
      const id = (out as { id?: string }).id;
      return { subscriptionId: id ?? row.subscription_id };
    },
    5,
  );
};
