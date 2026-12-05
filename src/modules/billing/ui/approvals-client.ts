// سجل الموافقات (قرار 3 و4 — 6 ديسمبر 2026): قراءة سجل طلبات الموافقة وقراراتها من GET /billing/approvals.
import { api, HttpError, type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';

export type ApprovalOperation = 'payroll' | 'expense' | 'credit_note' | 'refund';
export interface ApprovalRow {
  request_id: string; operation_type: ApprovalOperation; operation_id: string; operation_version: number;
  currency: string; amount_minor: number; amount_egp_minor: number; limit_egp_minor: number;
  required_role: 'owner' | 'admin'; prepared_by: string; created_at: string;
  requested_by: string | null; summary_json: string | null;
  approval_id: string | null; decision: 'approved' | 'rejected' | null;
  reason_code: string | null; reason_text: string | null; decided_by: string | null; decided_at: string | null;
}
/** نفس شرط الراوت على السيرفر: قراءة الحسابات كاملة. */
export const canReadApprovals = (me: Me) => permissionScope(me, 'billing.read') === 'all';
const int = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
export async function loadApprovals(me: Me, signal: AbortSignal): Promise<ApprovalRow[]> {
  if (!canReadApprovals(me)) throw new HttpError(403, 'forbidden');
  const r = await api<{ rows: ApprovalRow[] }>('GET', '/billing/approvals?limit=100', undefined, signal);
  // أي شكل مش متوقع ← خطأ واضح بدل قايمة فاضية توحي إن مفيش موافقات.
  if (!r || !Array.isArray(r.rows) || r.rows.some((x) => !x || typeof x.request_id !== 'string' || !int(x.amount_minor) || !int(x.amount_egp_minor) || !int(x.limit_egp_minor))) throw new HttpError(500, 'internal');
  return r.rows;
}

export interface ApprovalSummary { draft_version: number; first_version: boolean; facts: Record<string, unknown>; changes: { field: string; before: unknown; after: unknown }[] }
/** ملخص التغيير المسجّل وقت طلب الاعتماد؛ أي شكل مش متوقع ← null (الشاشة بتعرض «مش متاح» بدل تخمين). */
export function parseSummary(json: string | null): ApprovalSummary | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as Partial<ApprovalSummary>;
    if (!v || typeof v !== 'object' || !v.facts || typeof v.facts !== 'object' || !Array.isArray(v.changes) || typeof v.first_version !== 'boolean') return null;
    return v as ApprovalSummary;
  } catch { return null; }
}
