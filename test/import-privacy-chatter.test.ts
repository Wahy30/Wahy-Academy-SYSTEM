// سطر واحد مجمّع لعمليات الاستيراد الجماعية (قرار ٨ ديسمبر ٢٠٢٦): الدمج والإخفاء بيسجلوا
// سطر واحد على الأسرة بعدد الصفوف — مش سطر لكل صف، ومفيش سطر على معرّف مش موجود.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { call, testRuntime } from './support/harness';
import { createCard, resetFamilies } from './support/families-harness';
import { TxImpl } from '../src/worker/tx';
import { def as familiesDef } from '../src/modules/families/module';
import { mergeImportRows, eraseImportRows } from '../src/modules/families/import-privacy';

const rt = testRuntime();
const at = '2026-12-07T09:00:00.000Z';
let source = '', target = '';

async function reset() {
  const trgs = (await env.DB.prepare("SELECT name, sql FROM sqlite_master WHERE type='trigger' AND name IN ('entity_messages_no_update','entity_messages_no_delete')").all<{ name: string; sql: string }>()).results;
  await env.DB.batch([
    env.DB.prepare('DROP TRIGGER IF EXISTS entity_messages_no_update'),
    env.DB.prepare('DROP TRIGGER IF EXISTS entity_messages_no_delete'),
    env.DB.prepare('DELETE FROM entity_messages'),
    ...trgs.map((t) => env.DB.prepare(t.sql)),
    env.DB.prepare("DELETE FROM old_chats WHERE external_id LIKE 'fx:%'"),
    env.DB.prepare("DELETE FROM old_chat_batches WHERE id LIKE 'fx:%'"),
  ]);
  await resetFamilies();
  await env.DB.prepare("UPDATE users SET name='مالك تجريبي' WHERE id='u_owner'").run();
  source = (await createCard('+12025550181')).family.id;
  target = (await createCard('+12025550182')).family.id;
}
beforeEach(reset);

async function importRows(familyId: string, n: number) {
  await env.DB.prepare("INSERT INTO old_chat_batches(id,start_index,row_count,assignee_id,created_at,created_by,updated_at) VALUES('fx:b1',0,10,'u_owner',?1,'user:u_owner',?1)").bind(at).run();
  for (let i = 0; i < n; i++) {
    await env.DB.prepare("INSERT INTO old_chats(id,batch_id,external_id,family_id,phone_e164,parent_name,raw_text,status,created_at,created_by,updated_at) VALUES(?1,'fx:b1',?2,?3,?4,'ولي أمر','نص المحادثة','pending',?5,'user:u_owner',?5)")
      .bind(`fx:oc_${familyId}_${i}`, `fx:ext_${familyId}_${i}`, familyId, '+2010000000' + i, at).run();
  }
}

it('دمج صفوف الاستيراد: سطر واحد على الأسرة الهدف بعدد الصفوف واسم الفاعل', async () => {
  await importRows(source, 2);
  const tx = new TxImpl({ db: env.DB, module: familiesDef, actor: 'user:u_owner', now: () => new Date(at) });
  await mergeImportRows(env.DB, tx, source, target, at);
  await tx.commit();

  const merged = await env.DB.prepare("SELECT entity_id, before_json, after_json FROM audit_log WHERE entity='families' AND action='merge_import_refs'").all<{ entity_id: string; before_json: string; after_json: string }>();
  expect(merged.results, 'سطر واحد بس، مش سطر لكل محادثة').toHaveLength(1);
  expect(merged.results[0]!.entity_id).toBe(target);
  expect(JSON.parse(merged.results[0]!.before_json)).toMatchObject({ family_id: source });
  expect(JSON.parse(merged.results[0]!.after_json)).toMatchObject({ family_id: target, matched_rows: 2 });

  const chatter = await call(rt, 'GET', '/api/chatter/family/' + target, { role: 'owner' });
  expect(chatter.status).toBe(200);
  const rows = (await chatter.json() as { rows: { id: string; body: string; author_name: string | null; meta: { field: string }[] | null }[] }).rows;
  const row = rows.find((r) => r.body === 'اتنقلت صفوف الاستيراد');
  expect(row, 'سطر الدمج في شاتر الأسرة').toBeDefined();
  const owner = await env.DB.prepare("SELECT name FROM users WHERE id='u_owner'").first<{ name: string }>();
  expect(row!.author_name).toBe(owner!.name);
  expect((row!.meta ?? []).map((m) => m.field)).toContain('matched_rows');
});

it('إخفاء صفوف الاستيراد: سطر واحد مجمّع بعدد الصفوف', async () => {
  await importRows(target, 2);
  const tx = new TxImpl({ db: env.DB, module: familiesDef, actor: 'user:u_owner', now: () => new Date(at) });
  await eraseImportRows(env.DB, tx, target, at);
  await tx.commit();

  const erased = await env.DB.prepare("SELECT before_json, after_json FROM audit_log WHERE entity='families' AND action='erase_import_rows'").all<{ before_json: string; after_json: string }>();
  expect(erased.results).toHaveLength(1);
  expect(JSON.parse(erased.results[0]!.before_json)).toMatchObject({ status: ['pending'] });
  expect(JSON.parse(erased.results[0]!.after_json)).toMatchObject({ status: 'erased', matched_rows: 2 });
  const left = await env.DB.prepare("SELECT status, raw_text FROM old_chats WHERE family_id=?1").bind(target).all<{ status: string; raw_text: string | null }>();
  expect(left.results.map((r) => r.status)).toEqual(['erased', 'erased']);
  expect(left.results.every((r) => r.raw_text === null)).toBe(true);
});
