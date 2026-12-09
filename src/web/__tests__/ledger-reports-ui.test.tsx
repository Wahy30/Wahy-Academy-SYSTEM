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
  rows: [{ key: '["a"]', account_code: 'receivable', account_number: '1040', account_label: 'مدينو الرسوم الدراسية (الأسر)', account_type: 'asset', category_code: null, source_type: null, debit: 1000, credit: 1000, revenue: 0, expense: 0, net_income: 0, cash_in: 0, cash_out: 0, cash_net: 0, normal_balance: 0, line_count: 300, lines: [line], lines_truncated: true, journal_ids: ['j1'] }] };
// 7 ديسمبر 2026: قايمة الإقفال بقت بترجّع تقرير الفروق (issues + next_cursor) مع الحالة، والعميل بيرفض رد ناقص.
const checklist = (locked: boolean) => ({ period: '2026-11', version: locked ? 1 : 0, locked, issue_count: 0, issue_count_at_close: null, draft_journal_count: 0, ready: true, global_ready: true, can_close: !locked, can_reopen: locked, issues: [], accepted_issues: [], accepted_truncated: false, orphan_acceptances: 0, next_cursor: null });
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
    // صياغة أحمد (4 Dec 2026): «15 حسابًا محاسبيًا · 748 سطر قيد» بدل «15 صف من 748 سطر».
    expect(host.textContent).toContain('1 حسابًا محاسبيًا · 2 سطر قيد');
    // حقل الفترة لازم يكون تقويم مش input أصلي.
    expect(host.querySelector('button[data-date-field]')).not.toBeNull();
    // ومفيش كتابة يدوية: مفيش input نصي جوه الحقل — القديم كان input[type=date] بيقبل كتابة، فالسطر ده بيفشل عليه.
    expect([...host.querySelector('.date-field')!.querySelectorAll<HTMLInputElement>('input')].filter(i=>i.type!=='time'&&i.type!=='hidden')).toHaveLength(0);
    // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: زرار التاريخ بقى aria-expanded كمان، فبنتخطاه عشان نوصل لزرار فتح الأسطر.
    await act(async () => { (host.querySelector('button[aria-expanded]:not([data-date-field])') as HTMLButtonElement).click(); });
    expect(host.textContent).toContain('معروض أول 1 سطر بس');
    const table=host.querySelector('table[aria-label="ميزان المراجعة"]')!;expect(table.querySelectorAll('thead th')).toHaveLength(5);expect(table.querySelectorAll('tbody tr')).toHaveLength(2);expect(table.querySelector('tbody tr:nth-child(2) td')?.getAttribute('colspan')).toBe('5');expect(table.querySelector('tfoot th[scope="row"]')?.textContent).toBe('الإجمالي');await act(async()=>table.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')!.click());expect(table.querySelectorAll('tbody tr')).toHaveLength(1);
  });
  // قرار الأب ٧ ديسمبر ٢٠٢٦: الرقم المجمّد والرقم الحالي بيتعرضوا الاتنين لو اختلفوا — الفرق معلومة محاسبية مش عيب يتخبّى.
  it('شهر مقفول: الرقم المجمّد والرقم الحالي مع بعض لو اختلفوا، والزيادة بعد الإقفال بتظهر كخطر', async () => {
    const screen = (extra: Record<string, unknown>) => vi.fn(async (u: string) => String(u).includes('/checklist') ? json({ ...checklist(true), ...extra }) : String(u).includes('/reports') ? json(report) : json({}));
    vi.stubGlobal('fetch', screen({ issue_count_at_close: 4, period_issue_count: 2 }));
    await act(async () => root.render(<LedgerReports me={me('owner')} />));
    expect(host.textContent).toContain('وقت الإقفال: 4'); expect(host.textContent).toContain('دلوقتي: 2');
    expect(host.textContent).not.toContain('بند مطابقة جديد في شهر مقفول');
    act(() => root.unmount()); root = createRoot(host);
    vi.stubGlobal('fetch', screen({ issue_count_at_close: 2, period_issue_count: 5 }));
    await act(async () => root.render(<LedgerReports me={me('owner')} />));
    expect(host.textContent).toContain('وقت الإقفال: 2'); expect(host.textContent).toContain('دلوقتي: 5');
    expect(host.textContent).toContain('ظهر 3 بند مطابقة جديد في شهر مقفول');
    act(() => root.unmount()); root = createRoot(host);
    vi.stubGlobal('fetch', screen({ issue_count_at_close: 3, period_issue_count: 3 }));
    await act(async () => root.render(<LedgerReports me={me('owner')} />));
    expect(host.textContent).toContain('وقت الإقفال: 3'); expect(host.textContent).not.toContain('وقت الإقفال: 3 — دلوقتي:');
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
    expect(host.textContent).toContain('إقفال الشهر للمالك بس.'); expect(host.textContent).not.toContain('إقفال الشهر الشهر');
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

  // QA 4 Dec 2026: فشل جلب أسماء الحسابات كان بيتبلع بصمت — بقى تحذير ظاهر مع إعادة محاولة.
  it('when account names fail to load it says so and offers a retry instead of failing silently', async () => {
    let fail = true;
    const fetch = vi.fn(async (u: string) => {
      if (String(u).includes('/billing/ledger/accounts')) return fail ? json({ error: { code: 'internal' } }, 500) : json({ accounts: [{ code: 'receivable', label: 'مدينو الرسوم الدراسية (الأسر)', number: '1040' }] });
      return String(u).includes('/checklist') ? json(checklist(false)) : String(u).includes('/reports') ? json(report) : json({});
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<LedgerReports me={me('owner')} />));
    // التنبيه بقى `ErrorState` مشترك: السبب من السجل + تفصيل بيقول إيه اللي ناقص + زرار «تحديث البيانات».
    // بنمسك التنبيه بنص التفصيل بتاعه بدل أتريبوت داخلي، فاللي بيتحرس هو اللي الموظف بيقراه.
    const namesNotice = () => Array.from(host.querySelectorAll('[role="alert"]')).find((e) => (e.textContent ?? '').includes('أسماء الحسابات ما اتحمّلتش')) ?? null;
    expect(namesNotice()?.textContent).toContain('أسماء الحسابات ما اتحمّلتش');
    fail = false;
    await act(async () => { Array.from(namesNotice()!.querySelectorAll('button')).find((b) => b.textContent === 'تحديث البيانات')!.click(); });
    expect(namesNotice()).toBeNull();
    expect(fetch.mock.calls.filter(([u]) => String(u).includes('/billing/ledger/accounts'))).toHaveLength(2);
  });

  // QA 4 Dec 2026: الأدمن بياخد 403 من /billing/ledger/accounts — التحذير كان بيظهر رغم إن الأسماء جاية من التقرير.
  it('as admin it never asks for the account catalog and shows no failure banner', async () => {
    const fetch = vi.fn(async (u: string) => String(u).includes('/checklist') ? json(checklist(false)) : String(u).includes('/reports') ? json(report) : json({}));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<LedgerReports me={me('admin')} />));
    expect(fetch.mock.calls.filter(([u]) => String(u).includes('/billing/ledger/accounts'))).toHaveLength(0);
    expect(Array.from(host.querySelectorAll('[role="alert"]')).some((e) => (e.textContent ?? '').includes('أسماء الحسابات ما اتحمّلتش'))).toBe(false);
  });

  it('عمود «الرقم» في ميزان المراجعة والأرباح والخسائر، والاسم بيتطبع مرة واحدة لو الفئة نفس الحساب (بنود ٤ و٥)', async () => {
    const twice = { ...report, rows: [{ ...report.rows[0], key: '["d"]', account_code: 'discount', account_number: '5020', account_label: 'خصم مسموح به', category_code: 'discount', category_label: 'خصم مسموح به', source_type: 'invoice' }] };
    const fetch = vi.fn(async (u: string) => String(u).includes('/billing/ledger/accounts') ? json({ accounts: [] }) : String(u).includes('/checklist') ? json(checklist(false)) : String(u).includes('/reports') ? json(twice) : json({}));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<LedgerReports me={me('admin')} />));
    expect(Array.from(host.querySelectorAll('th')).some((t) => t.textContent === 'الرقم')).toBe(true);
    expect(host.textContent).toContain('5020');
    expect((host.textContent ?? '').match(/خصم مسموح به/g)?.length).toBe(1);
  });
  // بند ٣: أرقام التقارير للأدمن من صف التقرير نفسه، مش من كتالوج المالك.
  it('an admin whose account catalog is forbidden still sees the report row number and name from the report response', async () => {
    const fetch = vi.fn(async (u: string) => {
      if (String(u).includes('/billing/ledger/accounts')) return json({ error: { code: 'forbidden', message: 'forbidden' } }, 403);
      if (String(u).includes('/checklist')) return json(checklist(false));
      if (String(u).includes('/reports')) return json(report);
      return json({});
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<LedgerReports me={me('admin')} />));
    const cells = [...host.querySelectorAll('tbody tr')].map((tr) => tr.textContent ?? '');
    expect(cells.some((c) => c.includes('1040'))).toBe(true);
    expect(cells.some((c) => c.includes('مدينو الرسوم الدراسية (الأسر)'))).toBe(true);
    expect(host.textContent).not.toContain('غير متاح');
  });
  it('a failed report shows an error, never an empty grid of numbers', async () => {
    const fetch = vi.fn(async (u: string) => {
      if (String(u).includes('/billing/ledger/accounts')) return json({ error: { code: 'forbidden', message: 'forbidden' } }, 403);
      if (String(u).includes('/checklist')) return json(checklist(false));
      if (String(u).includes('/reports')) return json({ error: { code: 'internal', message: 'failed' } }, 500);
      return json({});
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<LedgerReports me={me('admin')} />));
    expect(host.querySelector('tbody')).toBeNull();
    expect(host.textContent).not.toContain('1040');
  });

  it('B8-09: «فتح الشهر» شغال من غير سبب — الضغط بيودّي على خانة السبب وما بيعملش أي طلب', async () => {
    const fetch = fetchFor(true); vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<LedgerReports me={me('owner')} />));
    const btn = [...host.querySelectorAll('button')].find(b => b.textContent === 'فتح الشهر') as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    const postsBefore = fetch.mock.calls.filter(([, i]) => i?.method === 'POST').length;
    await act(async () => btn.click());
    expect(document.activeElement?.id).toBe('reopen-reason-input');
    expect(fetch.mock.calls.filter(([, i]) => i?.method === 'POST').length).toBe(postsBefore);
    expect(host.textContent).toContain('اكتب سبب فتح الشهر، 3 حروف على الأقل.');
  });

  // قرار المنسق ٧ ديسمبر ٢٠٢٦: قبول بند مطابقة بسبب إلزامي — والمحاسب بيشوف البند ومش بيقبل.
  it('owner accepts a documented issue with a reason; accountant gets no accept button', async () => {
    const row = { source_type: 'invoice', source_id: '01INVOICE', issue: 'amount_mismatch' };
    const withIssue = () => ({ ...checklist(false), issue_count: 1, ready: false, can_close: false, issues: [row] });
    const mock = () => { const f = vi.fn(async (u: string, init?: RequestInit) => init?.method === 'POST'
      ? json({ acceptance_id: '01ACC' }) : String(u).includes('/checklist') ? json(withIssue()) : String(u).includes('/reports') ? json(report) : json({}));
      vi.stubGlobal('fetch', f); return f; };
    mock();
    await act(async () => root.render(<LedgerReports me={me('coordinator')} />));
    expect(Array.from(host.querySelectorAll('button')).some((b) => b.textContent === 'قبول البند')).toBe(false);
    act(() => root.unmount()); root = createRoot(host);
    const fetch = mock();
    await act(async () => root.render(<LedgerReports me={me('owner')} />));
    const accept = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'قبول البند')!;
    await act(async () => accept.click());
    const confirm = () => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'تأكيد القبول') as HTMLButtonElement;
    expect(confirm().disabled).toBe(true);
    const input = host.querySelector('#accept-issue-reason') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(input, 'القيد مطابق للمستند بعد مراجعة الفاتورة الأصلية'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(confirm().disabled).toBe(false);
    await act(async () => confirm().click());
    const post = fetch.mock.calls.find(([, i]) => i?.method === 'POST')!;
    expect(String(post[0])).toContain('/billing/ledger/accept-issue');
    expect(JSON.parse(String(post[1]!.body))).toEqual({ source_type: 'invoice', source_id: '01INVOICE', issue: 'amount_mismatch', reason: 'القيد مطابق للمستند بعد مراجعة الفاتورة الأصلية' });
    expect(host.textContent).toContain('البند اتقبل واتسجل باسمك');
  });

  // ٩ ديسمبر ٢٠٢٦ (أحمد على الستيدج، شهر 2026-11): فوق كان مكتوب «مشاكل مطابقة في الشهر ده: 0 · قيود مسودة: 0 · جاهز للإقفال»
  // وتحت منه جدول عنوانه «أكواد مقبولة» فيه ٣ صفوف — الموظف بيقرا رقمين متضادين. الصفوف تفضل ظاهرة، والعنوان يقول هي إيه،
  // وسطر يقول إنها مش مشاكل ومش بتمنع الإقفال. العدّادات وحكم الجاهزية ما اتغيّرش (عرض بس).
  it('accepted rows stay visible under a heading that names them, without moving the counters or the close verdict', async () => {
    const accepted = (issue: string, source_id: string) => ({ source_type: 'invoice', source_id, issue, document_ref: source_id, reason: 'القيد اترحّل ١ ديسمبر والمستند بتاريخ نوفمبر', created_by: 'fictional-owner', created_at: '2026-12-01T10:00:00.000Z', actor_name: 'تجريبي' });
    const periodRows = [accepted('posting_date_mismatch', 'INV/2026/00190'), accepted('posting_date_mismatch', 'INV/2026/00198'), accepted('posting_date_mismatch', 'INV/2026/00227')];
    const mock = (accepted_issues: unknown[]) => { const f = vi.fn(async (u: string) => String(u).includes('/checklist') ? json({ ...checklist(false), period_issue_count: 0, accepted_issues }) : String(u).includes('/reports') ? json(report) : json({})); vi.stubGlobal('fetch', f); return f; };
    mock(periodRows);
    await act(async () => root.render(<LedgerReports me={me('owner')} />));
    // نفس الرقمين اللي الموظف بياخد عليهم قرار الإقفال — زي ما هم.
    expect(host.textContent).toContain('مشاكل مطابقة في الشهر ده: 0');
    expect(host.textContent).toContain('جاهز للإقفال');
    // الصفوف التلاتة لسه ظاهرة بالاسم.
    for (const id of ['INV/2026/00190', 'INV/2026/00198', 'INV/2026/00227']) expect(host.textContent).toContain(id);
    expect(host.textContent).toContain('مستندات الشهر اللي قيدها اترحّل في شهر تاني (3)');
    expect(host.textContent).toContain('دي مش مشاكل مفتوحة ومش بتمنع الإقفال');
    expect(host.textContent).not.toContain('أكواد مقبولة');
    // خليط أكواد مقبولة: العنوان العام، مش عنوان الترحيل — الجدول بيجمع أي كود اتقبل.
    act(() => root.unmount()); root = createRoot(host);
    mock([...periodRows, accepted('amount_mismatch', 'INV/2026/00300')]);
    await act(async () => root.render(<LedgerReports me={me('owner')} />));
    expect(host.textContent).toContain('بنود مقبولة بمراجعة بشرية (4)');
    expect(host.textContent).not.toContain('مستندات الشهر اللي قيدها اترحّل في شهر تاني');
    expect(host.textContent).toContain('مشاكل مطابقة في الشهر ده: 0');
  });
})
