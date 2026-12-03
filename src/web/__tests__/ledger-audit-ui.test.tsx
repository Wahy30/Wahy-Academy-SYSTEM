// Audit view (master plan M25): owner only, readable Arabic lines for source switches, month lock/reopen with reason.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me, Role } from '../api';
import { canOpenPage } from '../access';
import { LedgerAudit, describeEvent, type AuditEvent } from '../../modules/billing/ui/LedgerAudit';
const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'account.self'] });
const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
const ev = (o: Partial<AuditEvent>): AuditEvent => ({ id: 'e1', at: '2026-12-01T10:00:00.000Z', actor: 'user:u_owner', actor_name: 'مالك تجريبي', entity: 'financial_source_types', action: 'update', source_code: 'expense', account_code: null, before: { active: 0 }, after: { active: 1 }, ...o });
describe('ledger audit screen', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('describes each kind of event with the right source and reason, and only the owner opens the page', () => {
    expect(describeEvent(ev({}))).toBe('مصدر «ترحيل المصروفات (expense)»: غير نشط ← نشط');
    expect(describeEvent(ev({ entity: 'period_lock_actions', action: 'reopen', source_code: null, before: { period: '2026-11' }, after: { period: '2026-11', reason: 'تصحيح' } }))).toBe('فتح شهر نوفمبر 2026 · السبب: تصحيح');
    expect(describeEvent(ev({ entity: 'period_lock_actions', action: 'close', source_code: null, after: { period: '2026-11' } }))).toBe('إقفال شهر نوفمبر 2026');
    expect(canOpenPage(me('owner'), 'ledgerAudit')).toBe(true);
    for (const r of ['admin', 'sales', 'teacher'] as const) expect(canOpenPage(me(r), 'ledgerAudit')).toBe(false);
  });
  it('shows nothing and calls nothing for an admin; the owner sees who did it', async () => {
    const fetch = vi.fn(async () => json({ events: [ev({})], next_cursor: null })); vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<LedgerAudit me={me('admin')} />));
    expect(fetch).not.toHaveBeenCalled(); expect(host.querySelector('table')).toBeNull();
    act(() => root.unmount()); root = createRoot(host);
    await act(async () => root.render(<LedgerAudit me={me('owner')} />));
    expect(host.textContent).toContain('مالك تجريبي'); expect(host.textContent).toContain('مصدر «ترحيل المصروفات (expense)»');
  });
});
