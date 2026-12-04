// Ledger reports and month close screen (master plan M2-M4): access, separate currencies, drill-down, owner-only close with confirm.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me, Role } from '../api';
import { canOpenPage } from '../access';
import { LedgerReports } from '../../modules/billing/ui/LedgerReports';
const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'account.self'] });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const line = { line_id: 'l1', journal_id: 'j1', source_type: 'invoice', posting_date: '2026-11-03', debit: 1000, credit: 0, account_code: 'receivable' };
const report = { kind: 'trial_balance', currency: 'USD', period_start: '2026-12-01', period_end: '2026-12-01', total: { debit: 1000, credit: 1000, revenue: 0, expense: 0, net_income: 0, cash_in: 0, cash_out: 0, cash_net: 0 }, line_count: 2, row_count: 1, next_cursor: null,
  rows: [{ key: '["a"]', account_code: 'receivable', account_type: 'asset', category_code: null, source_type: null, debit: 1000, credit: 1000, revenue: 0, expense: 0, net_income: 0, cash_in: 0, cash_out: 0, cash_net: 0, normal_balance: 0, line_count: 300, lines: [line], lines_truncated: true, journal_ids: ['j1'] }] };
const checklist = (locked: boolean) => ({ period: '2026-11', version: locked ? 1 : 0, locked, issue_count: 0, draft_journal_count: 0, ready: true, can_close: !locked, can_reopen: locked });
describe('ledger reports screen', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const fetchFor = (locked = false) => vi.fn(async (u: string, init?: RequestInit) => init?.method === 'POST' ? json({ period: '2026-11', version: 1, locked: !locked }) : String(u).includes('/checklist') ? json(checklist(locked)) : String(u).includes('/reports') ? json(report) : json({}));
  it('only owner and admin can open the page', () => {
    for (const r of ['owner', 'admin'] as const) expect(canOpenPage(me(r), 'ledgerReports')).toBe(true);
    for (const r of ['sales', 'marketing', 'coordinator', 'teacher'] as const) expect(canOpenPage(me(r), 'ledgerReports')).toBe(false);
  });
  it('asks for one currency at a time and shows the truncation note when drilling down', async () => {
    const fetch = fetchFor(); vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<LedgerReports me={me('admin')} />));
    const url = String(fetch.mock.calls.find(([u]) => String(u).includes('/reports'))![0]);
    expect(url).toContain('currency=USD'); expect(url).toContain('kind=trial_balance');
    await act(async () => { (host.querySelector('button[aria-expanded]') as HTMLButtonElement).click(); });
    expect(host.textContent).toContain('معروض أول 1 سطر بس');
  });
  it('a locked month shows «مقفول» with no readiness verdict; the verdict only shows for an open month (owner numbers 1: التناقض)', async () => {
    vi.stubGlobal('fetch', fetchFor(true));
    await act(async () => root.render(<LedgerReports me={me('owner')} />));
    expect(host.textContent).toContain('مقفول');
    expect(host.textContent).not.toContain('جاهز للإقفال'); // بيغطي «مش جاهز للإقفال» كمان — شهر مقفول مالهوش حكم جاهزية
    act(() => root.unmount()); root = createRoot(host);
    vi.stubGlobal('fetch', fetchFor(false));
    await act(async () => root.render(<LedgerReports me={me('owner')} />));
    expect(host.textContent).toContain('جاهز للإقفال');
  });
  it('admin cannot close; owner closes only after confirming', async () => {
    const fetch = fetchFor(); vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<LedgerReports me={me('admin')} />));
    expect(host.textContent).toContain('الإقفال والفتح للمالك بس.'); expect(host.textContent).not.toContain('إقفال الشهر الشهر');
    expect(Array.from(host.querySelectorAll('button')).some((b) => b.textContent === 'إقفال الشهر')).toBe(false);
    act(() => root.unmount()); root = createRoot(host);
    await act(async () => root.render(<LedgerReports me={me('owner')} />));
    const btn = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'إقفال الشهر')!;
    await act(async () => btn.click());
    expect(fetch.mock.calls.some(([, i]) => i?.method === 'POST')).toBe(false);
    await act(async () => { Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'أيوه')!.click(); });
    const post = fetch.mock.calls.find(([, i]) => i?.method === 'POST')!;
    expect(String(post[0])).toContain('/billing/ledger/periods/'); expect(JSON.parse(String(post[1]!.body))).toMatchObject({ action: 'close', expected_version: 0, expected_locked: false });
  });

  it('عمود «الرقم» في ميزان المراجعة وقائمة الدخل، والاسم بيتطبع مرة واحدة لو الفئة نفس الحساب (بنود ٤ و٥)', async () => {
    const accounts = { accounts: [{ code: 'receivable', label: 'مدينو الرسوم', number: '1040' }, { code: 'discount', label: 'خصم مسموح به', number: '5020' }] };
    const twice = { ...report, rows: [{ ...report.rows[0], key: '["d"]', account_code: 'discount', category_code: 'discount', source_type: 'invoice' }] };
    const fetch = vi.fn(async (u: string) => String(u).includes('/billing/ledger/accounts') ? json(accounts) : String(u).includes('/checklist') ? json(checklist(false)) : String(u).includes('/reports') ? json(twice) : json({}));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<LedgerReports me={me('admin')} />));
    expect(Array.from(host.querySelectorAll('th')).some((t) => t.textContent === 'الرقم')).toBe(true);
    expect(host.textContent).toContain('5020');
    expect((host.textContent ?? '').match(/خصم مسموح به/g)?.length).toBe(1);
  });
});
