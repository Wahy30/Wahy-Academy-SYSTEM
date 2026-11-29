// Sibling discount rule (Ahmed, 29 Nov 2026; DECISIONS Q39). Pure and shared by the API (policy) and the invoice screen.
// Applies only when the family has two or more active subscriptions. Integer minor units only.
export type SiblingMode = 'off' | 'percent' | 'fixed';
export type SiblingScope = 'additional' | 'all';
export interface SiblingPolicy { mode: SiblingMode; bps: number; fixed: { USD: number; EGP: number }; scope: SiblingScope }
export const SIBLING_MODES: readonly SiblingMode[] = ['off', 'percent', 'fixed'];
export const SIBLING_SCOPES: readonly SiblingScope[] = ['additional', 'all'];
export function siblingPolicyFrom(v: { mode: number; bps: number; usd: number; egp: number; scope: number }): SiblingPolicy {
  return { mode: SIBLING_MODES[v.mode] ?? 'off', bps: v.bps, fixed: { USD: v.usd, EGP: v.egp }, scope: v.scope === 2 ? 'all' : 'additional' };
}
/**
 * Discount per line (subscription_id -> minor units). 'additional': the highest-priced line pays in full
 * (ties broken by subscription_id), every other line gets the discount. 'all': every line gets it.
 */
export function siblingLineDiscounts(p: SiblingPolicy, currency: 'USD' | 'EGP', activeSubscriptions: number, lines: readonly { subscription_id: string; amount: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  if (p.mode === 'off' || activeSubscriptions < 2 || lines.length === 0) return out;
  const order = [...lines].sort((a, b) => b.amount - a.amount || (a.subscription_id < b.subscription_id ? -1 : a.subscription_id > b.subscription_id ? 1 : 0));
  // Within one invoice the highest-priced line is the full-price child, so a single-line invoice under 'additional' gets none.
  const paying = p.scope === 'additional' ? order[0]!.subscription_id : null;
  for (const l of order) {
    if (paying !== null && l.subscription_id === paying) continue;
    const n = p.mode === 'percent' ? Number((BigInt(l.amount) * BigInt(p.bps) + 5000n) / 10000n) : Math.min(p.fixed[currency], l.amount);
    if (n > 0) out.set(l.subscription_id, Math.min(n, l.amount));
  }
  return out;
}
