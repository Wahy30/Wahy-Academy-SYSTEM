// audit-28 (LIKELY): أداة «مستنيين رد» بتحترم نطاق صلاحية المستخدم — المبيعات بتشوف عملاءها بس. بيانات وهمية.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { runTool } from '../src/modules/assistant/tools';
import { createCard, resetFamilies } from './support/families-harness';

beforeEach(async () => { await resetFamilies(); });

it('المبيعات (نطاق own) بتشوف المستنيين على عملائها بس، والمالك بيشوف الكل', async () => {
  const mine = await createCard('+12125550501', { assignee_id: 'u_sales' });
  const other = await createCard('+12125550502', { assignee_id: 'u_sales2' });
  const at = new Date().toISOString();
  for (const f of [mine, other]) {
    await env.DB.prepare('INSERT INTO whatsapp_windows (id, family_id, awaiting_since, created_at, updated_at) VALUES (?1, ?2, ?3, ?3, ?3)').bind('ww_' + f.family.id, f.family.id, at).run();
  }
  const sales = await runTool(env.DB, { id: 'u_sales', role: 'sales' }, 'waiting', {}, new Date());
  const owner = await runTool(env.DB, { id: 'u_owner', role: 'owner' }, 'waiting', {}, new Date());
  expect(sales).toContain(': 1');
  expect(owner).toContain(': 2');
});
