// الشاتر الموحد (5 ديسمبر 2026): رسالة/ملاحظة/صف نظام، حارس الصلاحية، والسجل append-only. بيانات وهمية بس.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { call, testRuntime } from './support/harness';
import { appendSystemMessage } from '../src/modules/chatter/service';
import type { Tx } from '../src/contracts/module';

const rt = testRuntime();

// الجدول append-only (trigger) — الاختبارات بس بتشيل الـ triggers مؤقتًا عشان تفضّي الجدول.
async function reset() {
  const trgs = (await env.DB.prepare("SELECT name, sql FROM sqlite_master WHERE type='trigger' AND name IN ('entity_messages_no_update','entity_messages_no_delete')").all<{ name: string; sql: string }>()).results;
  await env.DB.batch([
    env.DB.prepare('DROP TRIGGER IF EXISTS entity_messages_no_update'),
    env.DB.prepare('DROP TRIGGER IF EXISTS entity_messages_no_delete'),
    env.DB.prepare('DELETE FROM entity_messages'),
    env.DB.prepare("DELETE FROM users WHERE id IN ('u_owner','u_sales')"),
    ...trgs.map((t) => env.DB.prepare(t.sql)),
  ]);
  await env.DB.prepare("INSERT INTO users (id,name,username,password_hash,role,active,created_at,updated_at) VALUES ('u_owner','مالك تجريبي','t_owner','x','owner',1,'2026-12-05T00:00:00.000Z','2026-12-05T00:00:00.000Z')").run();
}
beforeEach(reset);

const path = (t = 'invoice', id = 'inv_1') => `/api/chatter/${t}/${id}`;

it('المالك يكتب رسالة والخط الزمني بيرجّعها باسمه', async () => {
  const r = await call(rt, 'POST', path(), { role: 'owner', body: { body: 'اتكلمت مع الأسرة واتفقنا على الخصم.' } });
  expect(r.status).toBe(201);
  const created = await r.json() as { kind: string; author: string };
  expect(created.kind).toBe('message');
  expect(created.author).toBe('user:u_owner');

  const list = await call(rt, 'GET', path(), { role: 'owner' });
  expect(list.status).toBe(200);
  const body = await list.json() as { rows: { body: string; kind: string; author_name: string | null }[] };
  expect(body.rows).toHaveLength(1);
  expect(body.rows[0]).toMatchObject({ kind: 'message', author_name: 'مالك تجريبي' });
});

it('الملاحظة نفس الجدول بفرق kind', async () => {
  const r = await call(rt, 'POST', path(), { role: 'owner', body: { kind: 'note', body: 'مراجعة داخلية: المبلغ مطابق للعقد.' } });
  expect(r.status).toBe(201);
  expect((await r.json() as { kind: string }).kind).toBe('note');
});

it('صف النظام مبيتكتبش من الـ API — بيتولد في ترانزاكشن الإجراء', async () => {
  const r = await call(rt, 'POST', path(), { role: 'owner', body: { kind: 'system', body: 'تم إنشاء فاتورة' } });
  expect(r.status).toBe(400);
  expect(await r.json()).toMatchObject({ error: { code: 'validation', reason: 'field_invalid_format', field: 'kind' } });
});

it('رسالة فاضية تترفض بسبب وحقل واضح', async () => {
  const r = await call(rt, 'POST', path(), { role: 'owner', body: { body: '   ' } });
  expect(r.status).toBe(400);
  expect(await r.json()).toMatchObject({ error: { reason: 'field_required', field: 'body' } });
});

it('نوع كيان مش معروف يترفض', async () => {
  const r = await call(rt, 'GET', '/api/chatter/payroll/1', { role: 'owner' });
  expect(r.status).toBe(400);
  expect(await r.json()).toMatchObject({ error: { reason: 'field_invalid_format', field: 'entity_type' } });
});

it('دور من غير صلاحية الشاتر بياخد 403', async () => {
  const r = await call(rt, 'GET', path(), { role: 'sales' });
  expect(r.status).toBe(403);
});

it('صف نظام بيتكتب بالدالة الوحيدة: kind=system، meta منظمة، وcreated_by باسم الوحدة', async () => {
  const calls: { sql: string; params: readonly unknown[] }[] = [];
  const tx = { run: (sql: string, params: readonly unknown[]) => { calls.push({ sql, params }); return tx; } } as unknown as Tx;
  appendSystemMessage(tx, { source: 'billing', code: 'invoice.created', entityType: 'invoice', entityId: 'inv_1', meta: [{ field: 'state', label: 'الحالة', from: 'draft', to: 'posted' }] });
  expect(calls).toHaveLength(1);
  expect(calls[0]!.params).toContain('module:billing');
  await env.DB.prepare(calls[0]!.sql).bind(...calls[0]!.params).run();
  const list = await call(rt, 'GET', path(), { role: 'owner' });
  const body = await list.json() as { rows: { kind: string; body: string; author: string; meta: { field: string; to: string }[] | null }[] };
  expect(body.rows[0]!.kind).toBe('system');
  expect(body.rows[0]!.body).toBe('تم إنشاء فاتورة');
  expect(body.rows[0]!.author).toBe('module:billing');
  expect(body.rows[0]!.meta).toEqual([{ field: 'state', label: 'الحالة', from: 'draft', to: 'posted' }]);
});

it('كود نظام أو مصدر مش مسموح بيترفض قبل أي كتابة', () => {
  const calls: unknown[] = [];
  const tx = { run: (...a: unknown[]) => { calls.push(a); return tx; } } as unknown as Tx;
  expect(() => appendSystemMessage(tx, { source: 'billing', code: 'invoice.paid', entityType: 'invoice', entityId: 'inv_1' })).toThrow(/code/);
  expect(() => appendSystemMessage(tx, { source: 'families', code: 'invoice.created', entityType: 'invoice', entityId: 'inv_1' })).toThrow(/source/);
  expect(calls).toHaveLength(0);
});

it('السجل append-only: التعديل والمسح مرفوضين على مستوى قاعدة البيانات', async () => {
  await call(rt, 'POST', path(), { role: 'owner', body: { body: 'رسالة' } });
  await expect(env.DB.prepare("UPDATE entity_messages SET body='x'").run()).rejects.toThrow(/append-only/);
  await expect(env.DB.prepare('DELETE FROM entity_messages').run()).rejects.toThrow(/append-only/);
});

// ===== حذف تعليق (5 ديسمبر 2026) =====
const post = async (body = 'تعليق للاختبار') => {
  const r = await call(rt, 'POST', path(), { role: 'owner', body: { body } });
  return (await r.json() as { id: string }).id;
};

it('الكاتب بيشيل تعليقه: بيختفي من الخط الزمني والصف بيفضل في الجدول بـdeleted_at', async () => {
  const id = await post('ملاحظة هتتشال');
  const del = await call(rt, 'DELETE', path() + '/' + id, { role: 'owner' });
  expect(del.status).toBe(200);
  expect(await del.json()).toEqual({ id, deleted: true });

  const list = await call(rt, 'GET', path(), { role: 'owner' });
  expect(((await list.json()) as { rows: unknown[] }).rows).toHaveLength(0);

  const row = await env.DB.prepare('SELECT body,deleted_by,deleted_at FROM entity_messages WHERE id=?1').bind(id).first<{ body: string; deleted_by: string; deleted_at: string }>();
  expect(row!.body).toBe('ملاحظة هتتشال');
  expect(row!.deleted_by).toBe('user:u_owner');
  expect(row!.deleted_at).toBeTruthy();
});

it('المالك بيشيل تعليق حد تاني، واللي مش كاتب ومش مالك بيترفض', async () => {
  await env.DB.prepare("INSERT INTO users (id,name,username,password_hash,role,active,created_at,updated_at) VALUES ('u_sales','مبيعات تجريبي','t_sales','x','coordinator',1,'2026-12-05T00:00:00.000Z','2026-12-05T00:00:00.000Z')").run();
  const other = await env.DB.prepare("INSERT INTO entity_messages (id,entity_type,entity_id,kind,body,meta_json,created_by,created_at) VALUES ('m_sales','invoice','inv_1','message','تعليق من مبيعات',NULL,'user:u_sales','2026-12-05T00:00:00.000Z')").run();
  expect(other.success).toBe(true);

  const denied = await call(rt, 'DELETE', path() + '/m_sales', { role: 'sales' });
  expect(denied.status).toBe(403);
  expect(await env.DB.prepare("SELECT deleted_at FROM entity_messages WHERE id='m_sales'").first<{ deleted_at: string | null }>()).toEqual({ deleted_at: null });

  const ok = await call(rt, 'DELETE', path() + '/m_sales', { role: 'owner' });
  expect(ok.status).toBe(200);
});

it('صف النظام مبيتشالش، ورسالة مش موجودة بترجع 404', async () => {
  await env.DB.prepare("INSERT INTO entity_messages (id,entity_type,entity_id,kind,body,meta_json,created_by,created_at) VALUES ('m_sys','invoice','inv_1','system','الفاتورة اتصدرت',NULL,'module:billing','2026-12-05T00:00:00.000Z')").run();
  const sys = await call(rt, 'DELETE', path() + '/m_sys', { role: 'owner' });
  expect(sys.status).toBe(403);
  expect(await env.DB.prepare("SELECT deleted_at FROM entity_messages WHERE id='m_sys'").first<{ deleted_at: string | null }>()).toEqual({ deleted_at: null });

  const missing = await call(rt, 'DELETE', path() + '/nope_1', { role: 'owner' });
  expect(missing.status).toBe(404);
});

it('uses the exact timestamp and ID across pages, including identical timestamps', async () => {
  const at='2026-12-05T09:30:00.000Z';
  await env.DB.batch(['m_a','m_b'].map(id=>env.DB.prepare("INSERT INTO entity_messages(id,entity_type,entity_id,kind,body,created_by,created_at) VALUES(?1,'invoice','inv_1','message',?1,'user:u_owner',?2)").bind(id,at)));
  await env.DB.prepare("INSERT INTO entity_messages(id,entity_type,entity_id,kind,body,created_by,created_at) VALUES('m_old','invoice','inv_1','message','old','user:u_owner','2026-12-05T09:29:59.000Z')").run();
  async function page(before?: string) {
    const r=await call(rt,'GET',path()+'?limit=1'+(before?'&before='+encodeURIComponent(before):''),{role:'owner'});
    expect(r.status).toBe(200); return await r.json() as {rows:{id:string;created_at:string}[];next:string|null};
  }
  const first=await page(); expect(first.rows.map(x=>x.id)).toEqual(['m_b']); expect(first.next).toBe(at+'|m_b');
  const second=await page(first.next!); expect(second.rows.map(x=>x.id)).toEqual(['m_a']); expect(second.next).toBe(at+'|m_a');
  const third=await page(second.next!); expect(third.rows.map(x=>x.id)).toEqual(['m_old']); expect(third.next).toBeNull();
  const invalid=await call(rt,'GET',path()+'?before='+encodeURIComponent(at+'|m_b|extra'),{role:'owner'});
  expect(invalid.status).toBe(400); expect(await invalid.json()).toMatchObject({error:{code:'validation',field:'before'}});
});
