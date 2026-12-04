// قايمة الأسر ورا كل رقم في القمع (قرار الأربعة ٣:٤٤ م): العدّ والقايمة من نفس الاستعلام، ونفس الفوج والفترة.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);
const from = '2027-07-01', to = '2027-07-02';
const familiesUrl = (stage: string) => '/reports/funnel/families?from=' + from + '&to=' + to + '&stage=' + stage;
const funnelUrl = '/reports/funnel?from=' + from + '&to=' + to + '&basis=first_conversation';

async function family(num: number, created: string) {
  const id = (await createCard('+121255503' + String(num).padStart(2, '0'))).family.id;
  await env.DB.prepare('UPDATE families SET created_at=?1 WHERE id=?2').bind(created, id).run();
  return id;
}
async function history(id: string, rowId: string, stage: string, at: string, actor = 'handler:test', previous = 'new_conversation') {
  await env.DB.prepare('INSERT INTO stage_history(id,family_id,from_stage_key,to_stage_key,at,actor,prev_id,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,NULL,?5,?5)').bind(rowId, id, previous, stage, at, actor).run();
}

describe('قايمة الأسر ورا رقم القمع', () => {
  it('same count as the funnel number, same cohort, and each row says where it came from', async () => {
    const paid = await family(10, '2027-07-01T09:00:00.000Z');
    const stuck = await family(11, '2027-07-01T10:00:00.000Z');
    const imported = await family(12, '2027-07-01T11:00:00.000Z');
    await history(paid, 'h-paid', 'paid', '2027-07-02T09:00:00.000Z');
    await history(stuck, 'h-stuck', 'qualified', '2027-07-01T12:00:00.000Z');
    await env.DB.prepare("UPDATE families SET stage_key='trial_booked' WHERE id=?1").bind(imported).run();

    const funnel = await req('GET', funnelUrl, 'marketing');
    expect(funnel.status).toBe(200);
    const all = await req('GET', familiesUrl('new_conversation'), 'marketing');
    expect(all.status).toBe(200);
    // نفس رقم القمع بالحرف
    expect(all.json.count).toBe(funnel.json.entered.new_conversation);
    expect(all.json.count).toBe(3);
    expect(all.json.families).toHaveLength(3);

    const paidList = await req('GET', familiesUrl('paid'), 'marketing');
    expect(paidList.json.count).toBe(funnel.json.entered.paid);
    expect(paidList.json.count).toBe(1);
    expect(paidList.json.families[0]).toMatchObject({ id: paid, entry_source: 'direct', current_stage: 'new_conversation' });

    const byId = Object.fromEntries(all.json.families.map((f: { id: string; entry_source: string }) => [f.id, f.entry_source]));
    expect(byId[paid]).toBe('direct');
    expect(byId[stuck]).toBe('direct');
    // كارت مستورد واقف على مرحلة من غير أي ترحيل مسجّل
    expect(byId[imported]).toBe('import');
  });

  it('rejects an unknown stage and a range longer than the funnel allows', async () => {
    const bad = await req('GET', familiesUrl('not_a_stage'), 'marketing');
    expect(bad.status).toBe(400);
    const long = await req('GET', '/reports/funnel/families?from=2027-01-01&to=2027-07-02&stage=paid', 'marketing');
    expect(long.status).toBe(400);
  });
});
