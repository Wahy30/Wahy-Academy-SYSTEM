// قرار ٨ ديسمبر ٢٠٢٦: الكاتبات الجماعية في tasks بتسجل سطر لكل مهمة بمعرّفها الحقيقي،
// وسطر واحد على الأسرة بعدد مهامها — مفيش سطر بيشاور على معرّف مش موجود.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { call, testRuntime } from './support/harness';
import { createCard, resetFamilies } from './support/families-harness';
import { TxImpl } from '../src/worker/tx';
import { def as tasksDef } from '../src/modules/tasks/module';
import { cancelOpenTasks } from '../src/modules/tasks/service';

const rt = testRuntime();
const at = '2026-12-07T09:00:00.000Z';
let familyId = '';

async function reset() {
  const trgs = (await env.DB.prepare("SELECT name, sql FROM sqlite_master WHERE type='trigger' AND name IN ('entity_messages_no_update','entity_messages_no_delete')").all<{ name: string; sql: string }>()).results;
  await env.DB.batch([
    env.DB.prepare('DROP TRIGGER IF EXISTS entity_messages_no_update'),
    env.DB.prepare('DROP TRIGGER IF EXISTS entity_messages_no_delete'),
    env.DB.prepare('DELETE FROM entity_messages'),
    ...trgs.map((t) => env.DB.prepare(t.sql)),
    env.DB.prepare("DELETE FROM tasks WHERE dedupe_key LIKE 'fx:%'"),
  ]);
  await resetFamilies();
  await env.DB.prepare("UPDATE users SET name='مالك تجريبي' WHERE id='u_owner'").run();
  const f = await createCard('+12025550171');
  familyId = f.family.id;
}
beforeEach(reset);

it('إلغاء جماعي: سطر لكل مهمة بمعرّفها + سطر واحد على الأسرة بالعدد', async () => {
  const keys = ['fx:bulk:1', 'fx:bulk:2'];
  await env.DB.batch(keys.map((key, i) => env.DB.prepare(
    "INSERT INTO tasks(id,scope,family_id,type_key,title,due_at,assignee_id,status,dedupe_key,created_at,created_by,updated_at) VALUES(?1,'family',?2,'followup','Fixture',?3,'u_sales','open',?4,?3,'user:u_owner',?3)",
  ).bind('t_fx_' + (i ? 'b' : 'a'), familyId, at, key)));
  const tx = new TxImpl({ db: env.DB, module: tasksDef, actor: 'user:u_owner', now: () => new Date(at) });
  await cancelOpenTasks(env.DB, tx, keys, 'trial_cancelled', new Date(at));
  await tx.commit();

  const rows = await env.DB.prepare("SELECT id,status FROM tasks WHERE dedupe_key IN ('fx:bulk:1','fx:bulk:2') ORDER BY id").all<{ id: string; status: string }>();
  expect(rows.results.map((r) => r.status)).toEqual(['cancelled', 'cancelled']);

  const perTask = await env.DB.prepare("SELECT entity_id, action, before_json, after_json FROM audit_log WHERE entity='tasks' AND entity_id IN ('t_fx_a','t_fx_b')").all<{ entity_id: string; action: string; before_json: string; after_json: string }>();
  expect(perTask.results.map((r) => r.entity_id).sort()).toEqual(['t_fx_a', 't_fx_b']);
  for (const r of perTask.results) {
    expect(r.action).toBe('cancel');
    expect(JSON.parse(r.before_json)).toMatchObject({ status: 'open' });
    expect(JSON.parse(r.after_json)).toMatchObject({ status: 'cancelled' });
  }

  const familyRow = await env.DB.prepare("SELECT entity_id, after_json FROM audit_log WHERE entity='families' AND entity_id=?1 AND action='tasks_cancelled'").bind(familyId).all<{ entity_id: string; after_json: string }>();
  expect(familyRow.results).toHaveLength(1);
  expect(JSON.parse(familyRow.results[0]!.after_json)).toMatchObject({ count: 2 });

  const taskChatter = await call(rt, 'GET', '/api/chatter/task/t_fx_a', { role: 'owner' });
  expect(taskChatter.status).toBe(200);
  const taskRows = (await taskChatter.json() as { rows: { id: string; body: string }[] }).rows;
  expect(taskRows.find((r) => r.id.startsWith('audit:'))!.body).toBe('اتلغى');

  const familyChatter = await call(rt, 'GET', '/api/chatter/family/' + familyId, { role: 'owner' });
  expect(familyChatter.status).toBe(200);
  const famRows = (await familyChatter.json() as { rows: { body: string; meta: { field: string; label: string; to: string | null }[] | null }[] }).rows;
  const batch = famRows.find((r) => r.body === 'اتلغت مهام');
  expect(batch, 'سطر الأسرة المجمّع').toBeDefined();
  expect(batch!.meta?.find((m) => m.field === 'count')).toMatchObject({ label: 'العدد', to: '2' });
});
