import type { Ctx } from './service';
import { conflict, invalid } from './validation';

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Reuse the existing rejection catalog and note requirement for both manual and superseded decisions.
export const REJECTION_CONFLICT='payment request rejection reason unavailable or requires a note';
const ACTIVE_REASON_SQL='SELECT requires_note FROM payment_rejection_reasons WHERE code=?1 AND active=1 AND deleted_at IS NULL';
export async function guardRejectionReason(ctx:Ctx,reason:string|null,note:string|null){
  const catalog=await ctx.db.prepare(ACTIVE_REASON_SQL).bind(reason).first<{requires_note:number}>();
  // قرار 8 ديسمبر 2026: المفتاح مش في الكتالوج أو محتاج ملاحظة = خطأ في المدخل (400 field_required)، مش تعارض بيانات.
  if(!catalog||catalog.requires_note===1&&note===null)return invalid(REJECTION_CONFLICT,'field_required','note');
  ctx.tx.assert(ACTIVE_REASON_SQL+' AND requires_note=?2',[reason,catalog.requires_note], 'rejection_reason_changed');
}
