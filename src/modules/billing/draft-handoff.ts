// نقطة واحدة لموديول تاني (الاشتراكات) عشان يعمل مسودة فاتورة من غير ما يلمس internals البيلينج
// (مراجعة جيميناي v4: `new TxImpl({module: billingDef})` من برّه الموديول = cross-module على الـinternals).
import type { Principal } from '../../contracts/api';
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { authorize } from '../../worker/rbac';
import { TxImpl } from '../../worker/tx';
import { def as billingDef } from './module';
import { createInvoiceDraft } from './invoice-drafts';
import type { Ctx } from './service';

export async function createDraftForPrincipal(db: D1Database, principal: Principal, now: Date, input: unknown): Promise<{ draft_id: string }> {
  if (principal.kind !== 'user') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const auth = authorize(principal, 'billing.recordPayment');
  if (!auth) throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const ctx = { db, now, auth, tx: new TxImpl({ db, module: billingDef, actor: `user:${principal.userId}`, now: () => now }) } as Ctx;
  return createInvoiceDraft(ctx, input);
}
