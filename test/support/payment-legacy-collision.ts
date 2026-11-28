// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Test-only historical collision fixture. Preserve existing DB allocation and audit guards.
import { planPayment,paymentIdentity,type Ctx } from '../../src/modules/billing/service';
import { normalize,allocationLimit } from '../../src/modules/billing/validation';
export async function recordLegacyCollision(ctx:Ctx,input:unknown){
  const v=normalize(input,await allocationLimit(ctx.db)),result=await planPayment(ctx,v,await paymentIdentity(v));
  await ctx.tx.commit();return result;
}
