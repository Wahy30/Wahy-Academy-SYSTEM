// بند 2 من مراجعة round62 (رِلي المنسق 4:47:39 م، تنفيذ معتمد 5:06:17 م): مفتاح ثبات ثابت لشاشة اعتماد المرتجعات —
// يتحسب حتميًا من محتوى الطلب نفسه (دفعة، مبلغ، عملة، سبب، مسجّل، لوت، تخصيصات) فإعادة الإرسال بعد timeout بترجع نفس الاعتماد بدل اعتماد مكرر.
export interface RefundApprovalKeyInput {
  payment_id: string; amount: number; currency: string; reason_code: string;
  requester_user_id: string; credit_lot_id: string | null;
  allocations: { allocation_id: string; amount: number }[];
}
const canonical = (v: RefundApprovalKeyInput): string =>
  ['refund-approval', 'v2', v.payment_id, String(v.amount), v.currency, v.reason_code, v.requester_user_id, v.credit_lot_id ?? '',
    ...[...v.allocations].sort((a, b) => a.allocation_id === b.allocation_id ? a.amount - b.amount : (a.allocation_id < b.allocation_id ? -1 : 1)).map((a) => `${a.allocation_id}:${a.amount}`),
  ].join('|');
export async function deriveRefundApprovalKey(v: RefundApprovalKeyInput): Promise<string> {
  if (!crypto.subtle) throw new Error('secure-context-unavailable');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(v))));
  // بصيغة UUID v4 (الخدمة بتتحقق من الشكل): أول 16 بايت من الهاش مع بيتات الإصدار والمتغير.
  digest[6] = (digest[6]! & 0x0f) | 0x40; digest[8] = (digest[8]! & 0x3f) | 0x80;
  const h = [...digest.subarray(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
