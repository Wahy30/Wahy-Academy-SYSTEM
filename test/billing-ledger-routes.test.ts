// Master plan batch 1 (M2-M4): ledger report, journal, period state, close checklist and lock routes over HTTP. Fictional data, local D1 only.
import { beforeAll, describe, expect, it } from 'vitest';
import { active, env, invoice, late, run } from './support/accounting-review-2';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment'); });
const Z = '01HZZZZZZZZZZZZZZZZZZZZZZZ';
const READS = [`/billing/ledger/reports?kind=trial_balance&currency=USD&period_end=2026-12-31&period_start=2026-01-01`, `/billing/ledger/journals/${Z}`, '/billing/ledger/periods/2026-01', '/billing/ledger/periods/2026-01/checklist'];

describe('ledger report and period routes', () => {
  it.each(['sales', 'marketing', 'coordinator', 'teacher'] as const)('%s cannot open any ledger report route', async (role) => {
    for (const p of READS) expect((await req('GET', p, role)).status, `${role} ${p}`).toBe(403);
    expect((await req('POST', '/billing/ledger/periods/2026-01/lock', role, { action: 'close', expected_version: 0, expected_locked: false })).status).toBe(403);
  });
  it('admin reads but cannot close or reopen a month', async () => {
    for (const p of READS.filter((x) => !x.includes('/journals/'))) expect((await req('GET', p, 'admin')).status, p).toBe(200);
    expect((await req('POST', '/billing/ledger/periods/2026-01/lock', 'admin', { action: 'close', expected_version: 0, expected_locked: false })).status).toBe(403);
  });
  it('rejects bad kind, extra query fields, bad limit and bad cursor', async () => {
    const base = 'currency=USD&period_end=2026-12-31&period_start=2026-01-01';
    expect((await req('GET', `/billing/ledger/reports?kind=nope&${base}`, 'owner')).status).toBe(400);
    expect((await req('GET', `/billing/ledger/reports?kind=trial_balance&${base}&x=1`, 'owner')).status).toBe(400);
    expect((await req('GET', `/billing/ledger/reports?kind=trial_balance&${base}&limit=abc`, 'owner')).status).toBe(400);
    expect((await req('GET', `/billing/ledger/reports?kind=balances&${base}`, 'owner')).status).toBe(400);
    expect((await req('GET', '/billing/ledger/periods/2026-01/checklist?after=notjson', 'owner')).status).toBe(400);
    expect((await req('GET', '/billing/ledger/periods/2026-13', 'owner')).status).toBe(400);
    expect((await req('GET', `/billing/ledger/journals/${Z}`, 'owner')).status).toBe(409);
  });
  it('an issued invoice shows in the trial balance and income statement, and drills down to its journal', async () => {
    const { id } = await invoice((await createCard('+12025550171')).family.id);
    const tb = await req('GET', '/billing/ledger/reports?kind=trial_balance&currency=USD&period_end=2099-12-31&period_start=2000-01-01', 'admin');
    expect(tb.status).toBe(200);
    expect(tb.json).toMatchObject({ kind: 'trial_balance', currency: 'USD', balanced: true });
    expect(tb.json.line_count).toBeGreaterThan(0);
    const inc = await req('GET', '/billing/ledger/reports?kind=income_statement&currency=USD&period_end=2099-12-31&period_start=2000-01-01', 'owner');
    expect(inc.json.total.revenue).toBeGreaterThan(0);
    const journalId = tb.json.rows[0].journal_ids[0] as string;
    const j = await req('GET', `/billing/ledger/journals/${journalId}`, 'owner');
    expect(j.status).toBe(200); expect(j.json.journal.id).toBe(journalId);
    expect(id).toBeTruthy(); expect(late).toBeTruthy();
  });
  it('owner closes, reopen needs a reason that lands in the audit record, stale versions are refused', async () => {
    const lock = (body: Record<string, unknown>, role: 'owner' | 'admin' = 'owner') => req('POST', '/billing/ledger/periods/2026-02/lock', role, body);
    const s0 = await req('GET', '/billing/ledger/periods/2026-02', 'owner');
    expect(s0.json).toEqual({ period: '2026-02', version: 0, locked: false });
    const closed = await lock({ action: 'close', expected_version: 0, expected_locked: false });
    expect(closed.status).toBe(200); expect(closed.json).toMatchObject({ locked: true, version: 1 });
    expect((await lock({ action: 'close', expected_version: 0, expected_locked: false })).status).toBe(409);
    expect((await lock({ action: 'reopen', expected_version: 1, expected_locked: true })).status).toBe(400);
    expect((await lock({ action: 'reopen', expected_version: 1, expected_locked: true, reason: 'x' })).status).toBe(400);
    expect((await lock({ action: 'close', expected_version: 1, expected_locked: true, reason: 'not allowed on close' })).status).toBe(400);
    const reopened = await lock({ action: 'reopen', expected_version: 1, expected_locked: true, reason: 'تصحيح مصروف متأخر' });
    expect(reopened.status).toBe(200); expect(reopened.json).toMatchObject({ locked: false, version: 2 });
    const audit = await env.DB.prepare("SELECT after_json FROM audit_log WHERE entity='period_lock_actions' AND action='reopen' ORDER BY at DESC LIMIT 1").first<{ after_json: string }>();
    expect(JSON.parse(audit!.after_json)).toMatchObject({ period: '2026-02', version: 2, locked: false, reason: 'تصحيح مصروف متأخر' });
    const cl = await req('GET', '/billing/ledger/periods/2026-02/checklist', 'owner');
    expect(cl.status).toBe(200); expect(cl.json).toMatchObject({ period: '2026-02', scope: 'global', locked: false, can_reopen: false });
    await run('SELECT 1');
  });
});
