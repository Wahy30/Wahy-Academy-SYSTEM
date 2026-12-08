// سجل الفاتورة: صفحة بمؤشر (at,id) بنفس ترتيب السجل، والإجمالي بيتحسب بنفس شروط الإخفاء بالحرف، ومفيش حركة بتتكرر
// (قرار المالك ٨ ديسمبر ٢٠٢٦). بيانات وهمية، D1 محلي.
import { beforeAll, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { readInvoiceActivity } from '../src/modules/billing/ledger-audit';
import { ulid } from '../src/shared/ulid';
import { req, resetFamilies } from './support/families-harness';

const owner: Principal = { kind: 'user', userId: 'u_owner', role: 'owner' };
const now = new Date('2026-12-08T00:00:00.000Z');
const ctx = (): Ctx => ({ db: env.DB, now, auth: authorize(owner, 'billing.readLedger')!, tx: new TxImpl({ db: env.DB, module: def, actor: 'user:u_owner' as never, now: () => now }) });
const run = (sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).run();
const invoice = ulid();

beforeAll(async () => {
  await resetFamilies();
  for (let i = 1; i <= 5; i++) await run("INSERT INTO audit_log(id,at,actor,entity,entity_id,action,after_json) VALUES(?1,?2,'user:u_owner','invoices',?3,'void',NULL)", ulid(), `2026-01-0${i}T10:00:00.000Z`, invoice);
  // صفوف مخفية على نفس الفاتورة (update) — لازم تتشال من الصفوف ومن العد بنفس الشرط.
  for (let i = 1; i <= 3; i++) await run("INSERT INTO audit_log(id,at,actor,entity,entity_id,action,after_json) VALUES(?1,?2,'user:u_owner','invoices',?3,'update',NULL)", ulid(), `2026-01-0${i}T11:00:00.000Z`, invoice);
});

describe('سجل الفاتورة — الترقيم والإجمالي', () => {
  it('الصفحة بمؤشر (at,id)، الإجمالي ثابت، مفيش حركة بتتكرر، والمخفي مش محسوب', async () => {
    const p1 = await readInvoiceActivity(ctx(), invoice, 2);
    expect(p1.events).toHaveLength(2);
    expect(p1.total).toBe(5);
    expect(p1.next_cursor).toBe(`${p1.events[1]!.at}|${p1.events[1]!.id}`);
    const seen = new Set(p1.events.map((e) => e.id));
    let cursor: string | null = p1.next_cursor, pages = 1;
    while (cursor) {
      const p = await readInvoiceActivity(ctx(), invoice, 2, cursor);
      expect(p.total).toBe(5);
      pages++;
      for (const e of p.events) { expect(seen.has(e.id)).toBe(false); seen.add(e.id); }
      cursor = p.next_cursor;
    }
    expect(seen.size).toBe(5);
    expect(pages).toBe(3);
  });
  it('صفحة ناقصة معناها آخر صفحة: مفيش مؤشر عليها', async () => {
    const p = await readInvoiceActivity(ctx(), invoice, 10);
    expect(p.events).toHaveLength(5);
    expect(p.next_cursor).toBeNull();
    expect(p.total).toBe(5);
  });
  it('مؤشر أو حد صفحة مش صالح بيترفض', async () => {
    await expect(readInvoiceActivity(ctx(), invoice, 2, 'garbage')).rejects.toBeTruthy();
    await expect(readInvoiceActivity(ctx(), invoice, 500)).rejects.toBeTruthy();
  });
});
  it('الراوت المستقل بيرجّع الصفحة والإجمالي ومؤشر الصفحة اللي بعدها', async () => {
    const r = await req('GET', `/billing/invoices/${invoice}/activity?limit=2`, 'owner');
    expect(r.status).toBe(200);
    const j = r.json as { events: { id: string }[]; total: number; next_cursor: string | null };
    expect(j.events).toHaveLength(2);
    expect(j.total).toBe(5);
    expect(typeof j.next_cursor).toBe('string');
    const next = await req('GET', `/billing/invoices/${invoice}/activity?limit=2&after=${encodeURIComponent(j.next_cursor!)}`, 'owner');
    const j2 = next.json as { events: { id: string }[]; total: number };
    expect(j2.events.some((e) => e.id === j.events[0]!.id)).toBe(false);
    expect(j2.total).toBe(5);
  });
