// الشاتر الموحد (5 ديسمبر 2026): رسالة/ملاحظة/صف نظام، حارس الصلاحية، والسجل append-only. بيانات وهمية بس.
import { env,createExecutionContext,waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { call, testRuntime,ORIGIN } from './support/harness';
import { createCard,resetFamilies } from './support/families-harness';
import { createApp } from '../src/worker/app';
import type { Principal } from '../src/contracts/api';
import { TxImpl } from '../src/worker/tx';
import { def as billingDef } from '../src/modules/billing/module';
import { def as chatterDef } from '../src/modules/chatter/module';
import { authorize } from '../src/worker/rbac';
import { post as postMessage, ENTITY_TYPES } from '../src/modules/chatter/service';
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
    ...trgs.map((t) => env.DB.prepare(t.sql)),
  ]);
  await resetFamilies();
  await env.DB.prepare("UPDATE users SET name='مالك تجريبي' WHERE id='u_owner'").run();
  const f=await createCard('+12025550151');
  await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES('inv_1',?,'2026-11-01','2026-12-01','2026-11-05','USD',1000,0,1000,'open','2026-12-05T00:00:00.000Z','2026-12-05T00:00:00.000Z')").bind(f.family.id).run();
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
  // قرار 7 ديسمبر 2026: المبيعات بقى عندها billing.read بنطاق own (عشان تقرا الفاتورة اللي بتدفع عليها)،
  // فبقت بتعدي بوابة الصلاحية وتوصل لفحص النطاق (404 لسجل برّه نطاقها) بدل 403.
  // الـ403 لسه بيتحقق لدور مالوش chatter.read أصلاً — زي المدرس.
  const forbidden = await call(rt, 'GET', path(), { role: 'teacher' });
  expect(forbidden.status).toBe(403);
  const scoped = await call(rt, 'GET', path(), { role: 'sales' });
  expect(scoped.status).toBe(404);
});

it('صف نظام بيتكتب بالدالة الوحيدة: kind=system، meta منظمة، وcreated_by باسم الوحدة', async () => {
  const tx = new TxImpl({ db: env.DB, module: billingDef, actor: 'user:fixture-invoice-issuer' });
  tx.append('chatter.systemMessage', {
    source: 'billing', code: 'invoice.created', entityType: 'invoice', entityId: 'inv_1',
    meta: [{ field: 'state', label: 'الحالة', from: 'draft', to: 'posted' }],
  });
  expect(tx.pending).toBe(1);
  expect(tx.auditCount).toBe(1);
  await tx.commit();
  const list = await call(rt, 'GET', path(), { role: 'owner' });
  const body = await list.json() as { rows: { kind: string; body: string; author: string; meta: { field: string; to: string }[] | null }[] };
  expect(body.rows[0]!.kind).toBe('system');
  expect(body.rows[0]!.body).toBe('أنشأ الفاتورة');
  expect(body.rows[0]!.author).toBe('module:billing');
  expect(body.rows[0]!.meta).toEqual([{ field: 'state', label: 'الحالة', from: 'draft', to: 'posted' }]);
});

it('تعديل حقل على الأسرة بيظهر في الساتر بالقيمة القديمة والجديدة', async () => {
  const f = await createCard('+12025550152');
  const patch = await call(rt, 'PATCH', '/api/families/' + f.family.id, { role: 'owner', body: { next_step: 'اتصل بيهم بكرة', expected_updated_at: f.family.updated_at } });
  expect(patch.status).toBe(200);
  const list = await call(rt, 'GET', '/api/chatter/family/' + f.family.id, { role: 'owner' });
  const body = await list.json() as { rows: { kind: string; author_name: string | null; meta: { field: string; label: string; from: string | null; to: string | null }[] | null }[] };
  const row = body.rows.find(r => r.kind === 'system' && r.meta?.some(m => m.field === 'next_step'));
  expect(row).toBeDefined();
  expect(row!.author_name).toBe('مالك تجريبي');
  expect(row!.meta).toEqual(expect.arrayContaining([{ field: 'next_step', label: 'الخطوة الجاية', from: 'call back', to: 'اتصل بيهم بكرة' }]));
});

it('كود نظام أو مصدر مش مسموح بيترفض قبل أي كتابة', () => {
  const calls: unknown[] = [];
  const tx = { run: (...a: unknown[]) => { calls.push(a); return tx; } } as unknown as Tx;
  expect(() => appendSystemMessage(tx, { source: 'billing', code: 'invoice.paid', entityType: 'invoice', entityId: 'inv_1' })).toThrow(/code/);
  expect(() => appendSystemMessage(tx, { source: 'families', code: 'invoice.created', entityType: 'invoice', entityId: 'inv_1' })).toThrow(/source/);
  expect(calls).toHaveLength(0);
});

it('صف نظام بيحمل الفاعل البشري: الاسم بيظهر صاحب السطر، والمدخل نفسه مش فرق حقل', async () => {
  const tx = new TxImpl({ db: env.DB, module: billingDef, actor: 'user:u_owner' });
  tx.append('chatter.systemMessage', {
    source: 'billing', code: 'invoice.created', entityType: 'invoice', entityId: 'inv_1', actor: 'user:u_owner',
    meta: [{ field: 'reference', label: 'الرقم', from: null, to: 'INV/2026/00001' }],
  });
  await tx.commit();
  const list = await call(rt, 'GET', path(), { role: 'owner' });
  const body = await list.json() as { rows: { kind: string; body: string; author: string; author_name: string | null; meta: { field: string; label: string; from: string | null; to: string | null }[] | null }[] };
  expect(body.rows[0]).toMatchObject({ kind: 'system', body: 'أنشأ الفاتورة', author: 'module:billing', author_name: 'مالك تجريبي' });
  expect(body.rows[0]!.meta).toEqual([
    { field: 'actor', label: 'أنشأها', from: null, to: 'user:u_owner' },
    { field: 'reference', label: 'الرقم', from: null, to: 'INV/2026/00001' },
  ]);
});

it('فاعل بصيغة غلط أو مدخل actor جوّه meta بيترفض قبل أي كتابة', () => {
  const calls: unknown[] = [];
  const tx = { run: (...a: unknown[]) => { calls.push(a); return tx; } } as unknown as Tx;
  expect(() => appendSystemMessage(tx, { source: 'billing', code: 'invoice.created', entityType: 'invoice', entityId: 'inv_1', actor: 'system:job' })).toThrow(/actor/);
  expect(() => appendSystemMessage(tx, { source: 'billing', code: 'invoice.created', entityType: 'invoice', entityId: 'inv_1', meta: [{ field: 'actor', label: 'أنشأها', from: null, to: 'user:u_owner' }] })).toThrow(/actor/);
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

async function asPrincipal(p:Principal,method:string,url:string,body?:unknown){
  const context=createExecutionContext(),app=createApp(rt,{resolvePrincipal:async()=>p});
  const response=await app.fetch(new Request(ORIGIN+url,{method,headers:{origin:ORIGIN,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),env,context);
  await waitOnExecutionContext(context);return response;
}
it('record lifecycle and scoped access remain consistent across the timeline operations',async()=>{
  const a=await createCard('+12025550152',{assignee_id:'u_sales'}),b=await createCard('+12025550153',{assignee_id:'u_sales2'});
  const p:Principal={kind:'user',userId:'u_sales',role:'sales',grants:{'chatter.read':'own','chatter.post':'own','families.read':'own','families.write':'own'}};
  const own=path('family',a.family.id),other=path('family',b.family.id),created=await asPrincipal(p,'POST',own,{body:'fixture'});
  expect(created.status).toBe(201);const {id}=await created.json<{id:string}>();
  expect((await asPrincipal(p,'GET',own)).status).toBe(200);
  expect((await asPrincipal(p,'GET',other)).status).toBe(404);expect((await asPrincipal(p,'POST',other,{body:'fixture'})).status).toBe(404);
  expect((await asPrincipal(p,'DELETE',other+'/'+id)).status).toBe(404);
  expect((await asPrincipal({...p,grants:{'chatter.read':'all'}},'GET',own)).status).toBe(403);
  await env.DB.prepare('UPDATE families SET assignee_id=? WHERE id=?').bind('u_sales2',a.family.id).run();
  expect((await asPrincipal(p,'GET',own)).status).toBe(404);expect((await asPrincipal(p,'DELETE',own+'/'+id)).status).toBe(404);
  expect(await env.DB.prepare('SELECT deleted_at FROM entity_messages WHERE id=?').bind(id).first()).toEqual({deleted_at:null});
});
it('nonexistent parents cannot produce or expose timeline rows for any registered entity type',async()=>{
  for(const entityType of ENTITY_TYPES){
    const url=path(entityType,'fixture_missing');
    expect((await call(rt,'GET',url,{role:'owner'})).status).toBe(404);expect((await call(rt,'POST',url,{role:'owner',body:{body:'fixture'}})).status).toBe(404);
  }
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM entity_messages WHERE entity_id='fixture_missing'").first()).toEqual({n:0});
});
it('a concurrent reassignment invalidates the commit guard without leaving a message',async()=>{
  const f=await createCard('+12025550154',{assignee_id:'u_sales'}),p:Principal={kind:'user',userId:'u_sales',role:'sales',grants:{'chatter.read':'own','chatter.post':'own','families.read':'own','families.write':'own'}};
  const tx=new TxImpl({db:env.DB,module:chatterDef,actor:'user:u_sales',now:()=>new Date()});
  const commit=tx.commit.bind(tx);
  tx.commit=async()=>{await env.DB.prepare('UPDATE families SET assignee_id=? WHERE id=?').bind('u_sales2',f.family.id).run();return commit();};
  await expect(postMessage({db:env.DB,tx,auth:authorize(p,'chatter.post')!,now:new Date()},'family',f.family.id,{body:'fixture'})).rejects.toMatchObject({code:'conflict'});
  expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM entity_messages WHERE entity_id=?').bind(f.family.id).first()).toEqual({n:0});
});

it('سجل المراجعة بيتقرا في نفس الخط الزمني: نفس الترتيب، مفيش تكرار، والضجيج الداخلي مستبعد', async () => {
  const { family } = await createCard('+12025550159');
  const aud = (id: string, action: string, at: string) => env.DB.prepare("INSERT INTO audit_log(id,user_id,actor,entity,entity_id,action,before_json,after_json,request_id,at) VALUES(?1,NULL,'user:u_owner','families',?2,?3,NULL,NULL,NULL,?4)").bind(id, family.id, action, at);
  await env.DB.batch([
    aud('a_create', 'create', '2026-12-05T09:00:00.000Z'),
    aud('a_cache', 'stage_cache', '2026-12-05T09:01:00.000Z'),
    aud('a_merge', 'merge_children', '2026-12-05T09:02:00.000Z'),
    aud('a_dup', 'create', '2026-12-05T09:03:00.000Z'),
  ]);
  // صف نظام مكتوب لنفس الحدث في نفس الثانية ← سطر السجل بتاعه بيتجاهل (مصدرين لنفس الحدث)
  // صف نظام حقيقي بيحمل اسم الفاعل (زي invoice.created بعد الإصلاح) — ده اللي بيستبعد سطر السجل المكرر
  await env.DB.prepare("INSERT INTO entity_messages(id,entity_type,entity_id,kind,body,created_by,created_at,meta_json) VALUES('m_sys','family',?1,'system','تم إنشاء فاتورة','module:billing','2026-12-05T09:03:00.000Z','[{\"field\":\"actor\",\"label\":\"أنشأها\",\"from\":null,\"to\":\"user:u_owner\"}]')").bind(family.id).run();
  const url = `/api/chatter/family/${family.id}`;
  const body = await (await call(rt, 'GET', url, { role: 'owner' })).json() as { rows: { id: string; kind: string; body: string; created_at: string }[]; next: string | null };
  const ids = body.rows.map((r) => r.id);
  // الضجيج الداخلي مستبعد، والمكرر اتشال، والترتيب واحد على المصدرين
  expect(ids).not.toContain('audit:a_cache');
  expect(ids).not.toContain('audit:a_merge');
  expect(ids).not.toContain('audit:a_dup');
  expect(ids.indexOf('m_sys')).toBeLessThan(ids.indexOf('audit:a_create'));
  // الكاتب بقى عمود لوحده (author_name) والجسم فيه الفعل بس — العرض بيركّبهم
  expect(body.rows.find((r) => r.id === 'audit:a_create')).toMatchObject({ kind: 'system', body: 'اتسجل', author_name: 'مالك تجريبي' });
  // نفس المؤشر بيشتغل على الرسائل وصفوف السجل مع بعض
  const first = await (await call(rt, 'GET', url + '?limit=2', { role: 'owner' })).json() as { rows: { id: string; created_at: string }[]; next: string | null };
  expect(first.rows.map((r) => r.id)).toEqual(ids.slice(0, 2));
  expect(first.next).toBe(first.rows[1]!.created_at + '|' + first.rows[1]!.id);
  const second = await (await call(rt, 'GET', url + '?limit=2&before=' + encodeURIComponent(first.next!), { role: 'owner' })).json() as { rows: { id: string }[] };
  expect(second.rows[0]!.id).toBe(ids[2]);
});

it('شاتر الأسرة بيجمع أحداث مستنداتها (فواتير ودفعات) من نفس السجل — نمط أودو', async () => {
  const fam = (await env.DB.prepare("SELECT family_id FROM invoices WHERE id='inv_1'").first<{ family_id: string }>())!.family_id;
  const h = 'a'.repeat(64);
  await env.DB.prepare("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at) VALUES('pay_1',?1,'payment',500,'USD','2026-12-05T08:00:00.000Z',?2,?2,'2026-12-05T08:00:00.000Z','2026-12-05T08:00:00.000Z')").bind(fam, h).run();
  const aud = (id: string, entity: string, eid: string, action: string, at: string) => env.DB.prepare("INSERT INTO audit_log(id,user_id,actor,entity,entity_id,action,before_json,after_json,request_id,at) VALUES(?1,NULL,'user:u_owner',?2,?3,?4,NULL,NULL,NULL,?5)").bind(id, entity, eid, action, at);
  await env.DB.batch([
    aud('a_inv', 'invoices', 'inv_1', 'issue', '2026-12-05T09:00:00.000Z'),
    aud('a_pay', 'payments', 'pay_1', 'create', '2026-12-05T09:05:00.000Z'),
    aud('a_other', 'invoices', 'inv_other', 'issue', '2026-12-05T09:10:00.000Z'),
  ]);
  const rows = (await (await call(rt, 'GET', `/api/chatter/family/${fam}`, { role: 'owner' })).json() as { rows: { id: string; kind: string; body: string }[] }).rows;
  const ids = rows.map((r) => r.id);
  expect(ids).toContain('audit:a_inv');
  expect(ids).toContain('audit:a_pay');
  expect(ids).not.toContain('audit:a_other'); // فاتورة أسرة تانية مش بتظهر
  expect(rows.find((r) => r.id === 'audit:a_inv')).toMatchObject({ kind: 'system', body: 'فاتورة: اتصدرت', author_name: 'مالك تجريبي' });
  expect(rows.find((r) => r.id === 'audit:a_pay')).toMatchObject({ body: 'دفعة: اتسجل', author_name: 'مالك تجريبي' });

});

it('صف نظام من غير اسم مايشيلش سطر السجل — الحدث بيفضل ظاهر بالاسم اللي في الداتابيز', async () => {
  const { family } = await createCard('+12025550160');
  const at = '2026-12-06T10:00:00.000Z';
  await env.DB.prepare("INSERT INTO entity_messages(id,entity_type,entity_id,kind,body,created_by,created_at) VALUES('m_empty','family',?1,'system','حدث قديم','module:billing',?2)").bind(family.id, at).run();
  await env.DB.prepare("INSERT INTO audit_log(id,user_id,actor,entity,entity_id,action,before_json,after_json,request_id,at) VALUES('a_named',NULL,'user:u_owner','families',?1,'update',?2,?3,NULL,?4)").bind(family.id, JSON.stringify({ next_step: 'a' }), JSON.stringify({ next_step: 'b' }), at).run();
  const rows = (await (await call(rt, 'GET', '/api/chatter/family/' + family.id, { role: 'owner' })).json() as { rows: { id: string; author_name: string | null; meta: { field: string }[] | null }[] }).rows;
  const row = rows.find((r) => r.id === 'audit:a_named');
  // الحدث اللي في الداتابيز مايتشالش لصالح صف نظام فاضي، واسم الفاعل بيوصل للشاشة
  expect(row).toBeDefined();
  expect(row!.author_name).toBe('مالك تجريبي');
});

it('شاتر رقم الأسرة: صف حقيقي بلافتة عربية واسم الفاعل', async () => {
  const { contacts } = await createCard('+12025550163');
  const contactId = String(contacts[0]!.id);
  const res = await call(rt, 'GET', '/api/chatter/family_contact/' + contactId, { role: 'owner' });
  expect(res.status).toBe(200);
  const rows = (await res.json() as { rows: { id: string; kind: string; body: string; author_name: string | null }[] }).rows;
  const created = rows.find((r) => r.id.startsWith('audit:'));
  expect(created, 'سطر السجل بتاع إنشاء الرقم').toBeDefined();
  expect(created!.body).toBe('اتسجل');
  expect(created!.author_name).toBe('Fake admin');
});

it.each([
  ['expense', 'expenses', "INSERT INTO expenses(id,idempotency_key_hash,created_at,created_by) VALUES(?1,'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',?2,'user:u_owner')", 'update', { amount: 1000, currency: 'USD' }, { amount: 1200, currency: 'USD' }, 'اتعدّل', 'amount'],
  ['task', 'tasks', "INSERT INTO tasks(id,scope,type_key,title,due_at,assignee_id,created_at,updated_at) VALUES(?1,'system','followup','Fixture task',?2,'u_sales',?2,?2)", 'complete', { status: 'open' }, { status: 'done' }, 'اتقفلت', 'status'],
  ['user', 'users', "INSERT INTO users(id,name,username,password_hash,role,created_at,updated_at) VALUES(?1,'Fixture user','fx_user','x','sales',?2,?2)", 'update', { email: 'a@b.c', role: 'sales' }, { email: 'd@e.f', role: 'owner' }, 'اتعدّل', null],
])('شاتر %s: صف حقيقي، لافتة عربية، اسم الفاعل، والفرق من الداتابيز', async (type, entity, insert, action, before, after, label, diffField) => {
  const at = '2026-12-07T09:00:00.000Z', id = 'fx_' + type;
  await env.DB.prepare(insert).bind(id, at).run();
  await env.DB.prepare("INSERT INTO audit_log(id,user_id,actor,entity,entity_id,action,before_json,after_json,request_id,at) VALUES(?1,NULL,'user:u_owner',?2,?3,?4,?5,?6,NULL,?7)")
    .bind('fx_aud_' + type, entity, id, action, JSON.stringify(before), JSON.stringify(after), at).run();
  const res = await call(rt, 'GET', '/api/chatter/' + type + '/' + id, { role: 'owner' });
  expect(res.status).toBe(200);
  const rows = (await res.json() as { rows: { id: string; body: string; author_name: string | null; meta: { field: string; from: string | null; to: string | null }[] | null }[] }).rows;
  const row = rows.find((r) => r.id === 'audit:fx_aud_' + type);
  expect(row, type).toBeDefined();
  expect(row!.body).toBe(label);
  const owner = await env.DB.prepare("SELECT name FROM users WHERE id='u_owner'").first<{ name: string }>();
  expect(row!.author_name).toBe(owner!.name);
  if (diffField) {
    const diff = row!.meta?.find((m) => m.field === diffField);
    expect(diff, type + ' diff').toBeDefined();
    expect(diff!.to).not.toBeNull();
  } else {
    // سطر users مايعرضش إيميل ولا دور — ولا حتى كسطر فرق
    expect(JSON.stringify(row!.meta ?? [])).not.toContain('@');
    expect(row!.meta ?? []).toHaveLength(0);
  }
});

it('ساتر المطابقة مجمّع على all بس: البند لوحده not_found، والمجمّع بيعرض السطور', async () => {
  const at = '2026-12-07T09:00:00.000Z';
  await env.DB.prepare("INSERT INTO audit_log(id,user_id,actor,entity,entity_id,action,before_json,after_json,request_id,at) VALUES('fx_aud_rec',NULL,'user:u_owner','reconciliation_issues','all','confirm',NULL,?1,NULL,?2)")
    .bind(JSON.stringify({ status: 'confirmed' }), at).run();
  const item = await call(rt, 'GET', '/api/chatter/reconciliation_item/01M99A8FFS1N11ATVC64MJGS44', { role: 'owner' });
  expect(item.status, 'بند بعينه: مفيش ساتر أحسن من ساتر فاضي').toBe(404);
  const all = await call(rt, 'GET', '/api/chatter/reconciliation_item/all', { role: 'owner' });
  expect(all.status).toBe(200);
  const rows = (await all.json() as { rows: { id: string; body: string }[] }).rows;
  const row = rows.find((r) => r.id === 'audit:fx_aud_rec');
  expect(row, 'سطر المطابقة المجمّع').toBeDefined();
  expect(row!.body).toBe('اتأكد');
});
