// أحداث المراحل (قرار الأربعة ٣:٤٤ م): كل انتقال بيتسجل في family_stage_events بتاريخه ومصدره، ومفيش تكرار.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { computeStage } from '../src/modules/pipeline/queries';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);
const rows = () => env.DB.prepare('SELECT family_id, stage_key, event_date, source, external_id FROM family_stage_events ORDER BY created_at').all<{ family_id: string; stage_key: string; event_date: string; source: string; external_id: string }>();

describe('أحداث المراحل', () => {
  it('نقل يدوي من اللوحة بيكتب حدث «مباشر» بتاريخ القاهرة', async () => {
    const f = (await createCard('+12125550400')).family.id;
    const cur = await computeStage(env.DB, f);
    const moved = await req('POST', '/pipeline/families/' + f + '/move', 'admin', { to_stage_key: 'qualified', expected_last_history_id: cur.last_history_id });
    expect(moved.status).toBe(200);
    const all = (await rows()).results;
    const event = all.find((r) => r.family_id === f);
    expect(event).toBeDefined();
    expect(event).toMatchObject({ stage_key: 'qualified', source: 'direct' });
    expect(event!.event_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(event!.external_id).toMatch(/^stage:/);
  });

  it('الحدث نفسه مايتكررش لو اتحاول يتكتب تاني بنفس المفتاح', async () => {
    const f = (await createCard('+12125550401')).family.id;
    await env.DB.prepare("INSERT OR IGNORE INTO family_stage_events (id, family_id, stage_key, event_date, source, external_id, created_by, created_at) VALUES ('evt-1', ?1, 'qualified', '2027-07-01', 'direct', 'stage_history:dup', NULL, '2027-07-01T10:00:00.000Z')").bind(f).run();
    await env.DB.prepare("INSERT OR IGNORE INTO family_stage_events (id, family_id, stage_key, event_date, source, external_id, created_by, created_at) VALUES ('evt-2', ?1, 'qualified', '2027-07-01', 'direct', 'stage_history:dup', NULL, '2027-07-01T10:05:00.000Z')").bind(f).run();
    const mine = (await rows()).results.filter((r) => r.family_id === f);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.external_id).toBe('stage_history:dup');
  });
});
